import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOrder } from "../core/money/money";
import { saveProduct, touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { applyVerifiedGateway } from "./gateway.server";
import { v4PaidFacts } from "./gateway-facts";

const ORDER = "aaaaaaaa-0000-4000-8000-0000000000a1";
const SHOP = "bbbbbbbb-0000-4000-8000-0000000000c9";

describe("факты оплаты v4", () => {
  it("Stripe: только оплаченная сессия, числовой заказ v3 не берётся", () => {
    const session = (type: string, payment_status: string, order: string) => ({
      type,
      data: {
        object: {
          object: "checkout.session",
          id: "cs_1",
          payment_status,
          amount_total: 100_000,
          currency: "kzt",
          payment_intent: "pi_1",
          metadata: { v4_order_id: order },
        },
      },
    });
    expect(v4PaidFacts("stripe", session("checkout.session.expired", "unpaid", ORDER))).toBeNull();
    expect(
      v4PaidFacts("stripe", session("checkout.session.completed", "unpaid", ORDER)),
    ).toBeNull();
    expect(v4PaidFacts("stripe", session("checkout.session.completed", "paid", "274"))).toBeNull();
    expect(v4PaidFacts("stripe", session("checkout.session.completed", "paid", ORDER))).toEqual({
      orderId: ORDER,
      amountMinor: 100_000,
      currency: "KZT",
      externalRef: "pi_1",
    });
    expect(
      v4PaidFacts("stripe", session("checkout.session.async_payment_succeeded", "paid", ORDER))
        ?.externalRef,
    ).toBe("pi_1");
  });

  it("Prodamus только success, NOWPayments только finished, Kaspi только paid", () => {
    expect(
      v4PaidFacts("prodamus", {
        payment_status: "order_canceled",
        sum: "1500.00",
        currency: "kzt",
        v4_order_id: ORDER,
        order_num: "n1",
      }),
    ).toBeNull();
    expect(
      v4PaidFacts("prodamus", {
        payment_status: "success",
        sum: "1500.00",
        currency: "kzt",
        v4_order_id: ORDER,
        order_num: "n1",
        order_id: "511600",
      }),
    ).toMatchObject({ amountMinor: 150_000, externalRef: "511600" });
    expect(
      v4PaidFacts("nowpayments", {
        payment_status: "waiting",
        order_id: ORDER,
        price_amount: 100,
        price_currency: "kzt",
        payment_id: 9,
      }),
    ).toBeNull();
    expect(
      v4PaidFacts("nowpayments", {
        payment_status: "finished",
        order_id: ORDER,
        price_amount: 100,
        price_currency: "kzt",
        payment_id: 9,
      }),
    ).toMatchObject({ amountMinor: 10_000, externalRef: "9" });
    expect(
      v4PaidFacts("kaspi", {
        event: "invoice.status_changed",
        invoice: {
          status: "expired",
          amount: 10,
          currency: "KZT",
          id: 1,
          external_order_id: ORDER,
        },
      }),
    ).toBeNull();
    expect(
      v4PaidFacts("kaspi", {
        event: "invoice.status_changed",
        invoice: { status: "paid", amount: 10, currency: "KZT", id: 1, external_order_id: ORDER },
      }),
    ).toMatchObject({ amountMinor: 1_000 });
  });
});

describe("книга не получает неоплаченное", () => {
  let pg: PGlite;
  let orderId = "";
  const db = () => pgliteV4(pg);

  beforeAll(async () => {
    pg = await v4Db();
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [SHOP]);
    const saved = await saveProduct(db(), {
      botId: SHOP,
      title: "Файл",
      kind: "file",
      priceMinor: 100_000,
    });
    if (!saved.ok) throw new Error(saved.code);
    const buyer = await touchBuyer(db(), {
      botId: SHOP,
      channel: "web",
      externalId: "pay",
      country: "KZ",
    });
    const order = await createOrder(db(), {
      botId: SHOP,
      buyerId: buyer,
      country: "KZ",
      productIds: [saved.value],
      by: "test",
    });
    if (!order.ok) throw new Error(order.code);
    orderId = order.value.id;
  }, 60_000);
  afterAll(async () => pg.close());

  const ledger = () =>
    pg.query<{ n: number }>("select count(*)::int n from v4.ledger where bot_id = $1", [SHOP]);

  it("истёкшая сессия Stripe, неуспешный Prodamus и NOWPayments waiting не пишут книгу", async () => {
    await applyVerifiedGateway(db(), SHOP, "stripe", {
      type: "checkout.session.expired",
      data: {
        object: {
          object: "checkout.session",
          payment_status: "unpaid",
          amount_total: 100_000,
          currency: "kzt",
          metadata: { v4_order_id: orderId },
        },
      },
    });
    await applyVerifiedGateway(db(), SHOP, "prodamus", {
      payment_status: "order_canceled",
      sum: "1000.00",
      currency: "kzt",
      v4_order_id: orderId,
      order_num: "p1",
    });
    await applyVerifiedGateway(db(), SHOP, "nowpayments", {
      payment_status: "waiting",
      order_id: orderId,
      price_amount: 1000,
      price_currency: "kzt",
      payment_id: 4,
    });
    expect((await ledger()).rows[0]!.n).toBe(0);
  });

  it("оплата по несуществующему заказу открывает дело и не пишет книгу", async () => {
    const missing = "cccccccc-0000-4000-8000-0000000000c1";
    const r = await applyVerifiedGateway(db(), SHOP, "stripe", {
      type: "checkout.session.completed",
      data: {
        object: {
          object: "checkout.session",
          id: "cs_x",
          payment_status: "paid",
          amount_total: 100_000,
          currency: "kzt",
          payment_intent: "pi_missing",
          metadata: { v4_order_id: missing },
        },
      },
    });
    expect(r).toBe("unapplied");
    expect((await ledger()).rows[0]!.n).toBe(0);
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'payment_unmatched' and status = 'open'",
      [SHOP],
    );
    expect(cases.rows[0]!.n).toBe(1);
  });

  it("оплата по закрытому заказу: запись в книге и ровно одно дело, без дубля", async () => {
    const buyer = await touchBuyer(db(), {
      botId: SHOP,
      channel: "web",
      externalId: "closed",
      country: "KZ",
    });
    const product = (
      await pg.query<{ id: string }>("select id from v4.products where bot_id = $1 limit 1", [SHOP])
    ).rows[0]!.id;
    const made = await createOrder(db(), {
      botId: SHOP,
      buyerId: buyer,
      country: "KZ",
      productIds: [product],
      by: "test",
    });
    if (!made.ok) throw new Error(made.code);
    await pg.query("select v4.close_order($1, $2, 'cancelled', 'test', 'test')", [
      SHOP,
      made.value.id,
    ]);
    const r = await applyVerifiedGateway(db(), SHOP, "stripe", {
      type: "checkout.session.completed",
      data: {
        object: {
          object: "checkout.session",
          id: "cs_closed",
          payment_status: "paid",
          amount_total: 100_000,
          currency: "kzt",
          payment_intent: "pi_closed",
          metadata: { v4_order_id: made.value.id },
        },
      },
    });
    expect(r).toBe("flagged");
    const cases = await pg.query<{ kind: string }>(
      "select kind from v4.cases where bot_id = $1 and order_id = $2",
      [SHOP, made.value.id],
    );
    expect(cases.rows.map((c) => c.kind)).toEqual(["payment_on_closed"]);
  });

  it("Продамус: две оплаты одного заказа по двум ссылкам — две записи; повтор уведомления — одна", async () => {
    const before = (await ledger()).rows[0]!.n;
    // order_num — uuid заказа (один на все ссылки), order_id — номер платежа у Продамуса.
    const note = (paymentNo: string) => ({
      payment_status: "success",
      sum: "500.00",
      currency: "kzt",
      order_num: orderId,
      order_id: paymentNo,
    });
    expect(await applyVerifiedGateway(db(), SHOP, "prodamus", note("511601"))).toBe("recorded");
    expect(await applyVerifiedGateway(db(), SHOP, "prodamus", note("511601"))).toBe("recorded");
    expect(await applyVerifiedGateway(db(), SHOP, "prodamus", note("511602"))).toBe("recorded");
    const rows = await pg.query<{ external_ref: string; amount_minor: string }>(
      "select external_ref, amount_minor::text from v4.ledger where bot_id = $1 and method = 'prodamus' and kind = 'payment' order by id",
      [SHOP],
    );
    expect(rows.rows).toEqual([
      { external_ref: "511601", amount_minor: "50000" },
      { external_ref: "511602", amount_minor: "50000" },
    ]);
    expect((await ledger()).rows[0]!.n).toBeGreaterThanOrEqual(before + 2);
  });

  it("возврат через Kaspi: полный — в книгу на сумму платежа, повтор — ничего, частичный и чужой — дело (13.10)", async () => {
    const product = (
      await pg.query<{ id: string }>("select id from v4.products where bot_id = $1 limit 1", [SHOP])
    ).rows[0]!.id;
    const buyer = await touchBuyer(db(), {
      botId: SHOP,
      channel: "web",
      externalId: "refund",
      country: "KZ",
    });
    const made = await createOrder(db(), {
      botId: SHOP,
      buyerId: buyer,
      country: "KZ",
      productIds: [product],
      by: "test",
    });
    if (!made.ok) throw new Error(made.code);
    const id = made.value.id;
    expect(
      await applyVerifiedGateway(db(), SHOP, "kaspi", {
        event: "invoice.status_changed",
        invoice: { status: "paid", id: "inv-r1", v4_order_id: id, amount: "1000" },
      }),
    ).toBe("recorded");
    const refunded = (full: boolean, ref = "inv-r1") => ({
      event: "invoice.refunded",
      invoice: { id: ref, v4_order_id: id, is_fully_refunded: full },
    });
    expect(await applyVerifiedGateway(db(), SHOP, "kaspi", refunded(false))).toBe("unapplied");
    expect(await applyVerifiedGateway(db(), SHOP, "kaspi", refunded(true))).toBe("refunded");
    expect(await applyVerifiedGateway(db(), SHOP, "kaspi", refunded(true))).toBe("ignored");
    expect(await applyVerifiedGateway(db(), SHOP, "kaspi", refunded(true, "inv-x"))).toBe(
      "unapplied",
    );
    const money = await pg.query<{ kind: string; amount_minor: string }>(
      "select kind, amount_minor::text from v4.ledger where order_id = $1 and kind in ('payment', 'refund') order by id",
      [id],
    );
    expect(money.rows).toEqual([
      { kind: "payment", amount_minor: "100000" },
      { kind: "refund", amount_minor: "-100000" },
    ]);
    const cases = await pg.query<{ code: string }>(
      "select detail->>'code' code from v4.cases where bot_id = $1 and dedupe_key like 'refund:kaspi:%' order by 1",
      [SHOP],
    );
    expect(cases.rows.map((c) => c.code)).toEqual(["refund_partial", "refund_unmatched"]);
  });

  it("Продамус: карта РФ в форме в тенге — платёж в тенге, карта пометкой (13.7)", async () => {
    const facts = v4PaidFacts("prodamus", {
      payment_status: "success",
      sum: "500.00",
      currency: "rub",
      form_currency: "KZT",
      order_num: orderId,
      order_id: "511700",
    });
    expect(facts).toMatchObject({
      currency: "KZT",
      amountMinor: 50_000,
      externalRef: "511700",
      note: "картой RUB",
    });
    expect(
      await applyVerifiedGateway(db(), SHOP, "prodamus", {
        payment_status: "success",
        sum: "500.00",
        currency: "rub",
        form_currency: "KZT",
        order_num: orderId,
        order_id: "511700",
      }),
    ).toBe("recorded");
    const mismatch = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'currency_mismatch'",
      [SHOP],
    );
    expect(mismatch.rows[0]!.n).toBe(0);
    const row = await pg.query<{ currency: string; note: string }>(
      "select currency, note from v4.ledger where bot_id = $1 and method = 'prodamus' and external_ref = '511700'",
      [SHOP],
    );
    expect(row.rows).toEqual([{ currency: "KZT", note: "картой RUB" }]);
  });

  it("Продамус без номера платежа не сливается с прошлой оплатой: книга пуста, дело продавцу (12.4)", async () => {
    const before = (await ledger()).rows[0]!.n;
    const note = { payment_status: "success", sum: "500.00", currency: "kzt", order_num: orderId };
    expect(v4PaidFacts("prodamus", note)).toBeNull();
    expect(await applyVerifiedGateway(db(), SHOP, "prodamus", note)).toBe("unapplied");
    // Повтор того же уведомления — то же дело.
    expect(await applyVerifiedGateway(db(), SHOP, "prodamus", note)).toBe("unapplied");
    expect((await ledger()).rows[0]!.n).toBe(before);
    const cases = await pg.query<{ detail: { code?: string } }>(
      "select detail from v4.cases where bot_id = $1 and kind = 'payment_unmatched' and dedupe_key like 'pay:prodamus:unparsed:%'",
      [SHOP],
    );
    expect(cases.rows.map((c) => c.detail.code)).toEqual(["unparsed"]);
  });

  it("успешная оплата без суммы или валюты не молчит: дело продавцу, неуспешная — тишина (13.2)", async () => {
    const r = await applyVerifiedGateway(db(), SHOP, "kaspi", {
      event: "invoice.status_changed",
      invoice: { status: "paid", id: "inv-broken", v4_order_id: orderId, amount: "abc" },
    });
    expect(r).toBe("unapplied");
    expect(
      await applyVerifiedGateway(db(), SHOP, "kaspi", {
        event: "invoice.status_changed",
        invoice: { status: "expired", id: "inv-2", v4_order_id: orderId, amount: "abc" },
      }),
    ).toBe("ignored");
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and dedupe_key like 'pay:kaspi:unparsed:%'",
      [SHOP],
    );
    expect(cases.rows[0]!.n).toBe(1);
  });
});

describe("уведомление о заказе v4 или о старом заказе v3", () => {
  const V4 = "0b6c5f9e-6a1d-4c39-9c61-2f1f0d3e5a10";
  it("uuid заказа v4 — книга v4; числовой заказ v3 — путь v3", async () => {
    const { refersToV4Order } = await import("./gateway-facts");
    expect(refersToV4Order("prodamus", { order_num: V4, order_id: "123" })).toBe(true);
    expect(refersToV4Order("prodamus", { order_num: "273", order_id: "991" })).toBe(false);
    expect(refersToV4Order("kaspi", { invoice: { external_order_id: V4 } })).toBe(true);
    expect(refersToV4Order("kaspi", { invoice: { external_order_id: "274" } })).toBe(false);
    expect(refersToV4Order("stripe", { data: { object: { metadata: { v4_order_id: V4 } } } })).toBe(
      true,
    );
    expect(refersToV4Order("stripe", { data: { object: { metadata: { order_id: "5" } } } })).toBe(
      false,
    );
    expect(refersToV4Order("nowpayments", { order_id: "77" })).toBe(false);
    expect(refersToV4Order("robokassa", { v4_order_id: null })).toBe(false);
    expect(refersToV4Order("robokassa", { v4_order_id: V4 })).toBe(true);
  });
});
