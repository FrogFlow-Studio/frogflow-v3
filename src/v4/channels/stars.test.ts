import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeOrder, createOrder, orderMoney } from "../core/money/money";
import { pgliteV4, v4Db } from "../test/pg";
import { todayInTz } from "@/core/fulfillment/pure";
import { orderActOf } from "./card";
import { withStars } from "./dispatch.server";
import { payLinker, type PayLinkDeps } from "./pay-link.server";
import { buttonShop, runShopHook, v4ShopFacts, type CardPost, type ShopEvent } from "./shop-hook";
import {
  parseStarsPayload,
  preCheckoutOk,
  recordStarsPayment,
  staleText,
  starsInvoiceLink,
  starsPayload,
  type StarsFor,
} from "./stars";

/**
 * Звёзды Telegram в v4 (дыра 11, 4.4): счёт в XTR, проверка перед списанием,
 * запись платежа в книгу тем же путём, что у шлюзов, и повтор — та же запись.
 */

const A = "a1a1a1a1-0000-4000-8000-000000000114";
const CHAT = "777001";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
/** Курс как в v3: 1 ⭐ = 10 ₸, вверх. */
const starsFor: StarsFor = async (dueMinor, currency) =>
  currency === "KZT" ? Math.ceil(dueMinor / 100 / 10) : null;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

async function order(priceMinor = 500000): Promise<string> {
  const pid = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, 'Гайд', 'file', $2, false) returning id",
      [A, priceMinor],
    )
  ).rows[0]!.id;
  const buyer = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country) values ($1, 'KZ') returning id",
      [A],
    )
  ).rows[0]!.id;
  const made = await createOrder(db(), {
    botId: A,
    buyerId: buyer,
    country: "KZ",
    productIds: [pid],
    by: "bot",
  });
  if (!made.ok) throw new Error(made.code);
  return made.value.id;
}

const query = (orderId: string, over: Partial<Record<string, unknown>> = {}) => ({
  id: "q1",
  from: { id: Number(CHAT), language_code: "kk" },
  currency: "XTR",
  total_amount: 500,
  invoice_payload: starsPayload(orderId, CHAT),
  ...over,
});

describe("метка счёта", () => {
  it("несёт заказ и чат и не принимает чужое", () => {
    const id = "0f0f0f0f-0000-4000-8000-000000000001";
    expect(parseStarsPayload(starsPayload(id, CHAT))).toEqual({ orderId: id, chatId: CHAT });
    expect(parseStarsPayload("v3:" + id)).toBeNull();
    expect(parseStarsPayload(`v4s:${id}:${CHAT}:x`)).toBeNull();
    expect(parseStarsPayload(`v4s:not-a-uuid:${CHAT}`)).toBeNull();
    expect(parseStarsPayload(`v4s:${id}:abc`)).toBeNull();
    expect(starsPayload(id, CHAT).length).toBeLessThanOrEqual(128);
  });

  it("отказ на языке покупателя, по умолчанию русский", () => {
    expect(staleText("kk")).toMatch(/Тапсырыс/);
    expect(staleText("uz-UZ")).toMatch(/Buyurtma/);
    expect(staleText(undefined)).toMatch(/Заказ/);
  });
});

describe("проверка перед списанием", () => {
  it("свой открытый заказ, тот же покупатель, звёзд столько же — можно", async () => {
    const id = await order();
    expect(await preCheckoutOk(db(), A, query(id), starsFor)).toBe(true);
  });

  it("чужой чат, другая сумма, не XTR, закрытый заказ — нельзя", async () => {
    const id = await order();
    expect(await preCheckoutOk(db(), A, query(id, { from: { id: 1 } }), starsFor)).toBe(false);
    expect(await preCheckoutOk(db(), A, query(id, { total_amount: 499 }), starsFor)).toBe(false);
    expect(await preCheckoutOk(db(), A, query(id, { currency: "USD" }), starsFor)).toBe(false);
    expect(await preCheckoutOk(db(), A, query(id), async () => null)).toBe(false);
    const closed = await closeOrder(db(), {
      botId: A,
      orderId: id,
      status: "cancelled",
      by: "seller",
      reason: "test",
    });
    expect(closed.ok).toBe(true);
    expect(await preCheckoutOk(db(), A, query(id), starsFor)).toBe(false);
  });
});

describe("звёзды списаны", () => {
  const paid = (orderId: string, ref = "tg-charge-1") => ({
    currency: "XTR",
    total_amount: 500,
    invoice_payload: starsPayload(orderId, CHAT),
    telegram_payment_charge_id: ref,
  });

  it("платёж в книге на долг заказа, повтор — та же запись", async () => {
    const id = await order();
    expect(await recordStarsPayment(db(), A, Number(CHAT), paid(id))).toBe("recorded");
    const money = await orderMoney(db(), A, id);
    expect(money?.dueMinor).toBe(0);
    expect(money?.paidMinor).toBe(500000);
    const ledger = await pg.query<{ method: string; external_ref: string; note: string }>(
      "select method, external_ref, note from v4.ledger where bot_id = $1 and order_id = $2 and kind = 'payment'",
      [A, id],
    );
    expect(ledger.rows).toEqual([
      { method: "stars", external_ref: "tg-charge-1", note: "Telegram Stars: 500 ⭐" },
    ]);
    expect(await recordStarsPayment(db(), A, Number(CHAT), paid(id))).toBe("duplicate");
    const again = await pg.query("select 1 from v4.ledger where bot_id = $1 and order_id = $2", [
      A,
      id,
    ]);
    expect(again.rows.length).toBe(1);
  });

  it("заплатил не тот, кому выдан счёт, или заказа нет — дело продавцу, не тишина", async () => {
    const id = await order();
    expect(await recordStarsPayment(db(), A, 42, paid(id, "tg-charge-2"))).toBe("unapplied");
    const gone = "0f0f0f0f-0000-4000-8000-0000000000ff";
    expect(await recordStarsPayment(db(), A, Number(CHAT), paid(gone, "tg-charge-3"))).toBe(
      "unapplied",
    );
    const cases = await pg.query<{ code: string }>(
      "select detail->>'code' as code from v4.cases where bot_id = $1 and kind = 'payment_unmatched' order by created_at, id",
      [A],
    );
    expect(cases.rows.map((r) => r.code)).toEqual(["buyer_mismatch", "order_not_found"]);
    expect((await orderMoney(db(), A, id))?.paidMinor).toBe(0);
  });

  it("не звёзды и чужая метка — мимо", async () => {
    expect(
      await recordStarsPayment(db(), A, Number(CHAT), {
        currency: "USD",
        total_amount: 1,
        invoice_payload: "x",
      }),
    ).toBe("ignored");
  });
});

describe("счёт и кнопка", () => {
  it("ссылка createInvoiceLink в XTR на долг заказа", async () => {
    const seen: Record<string, unknown>[] = [];
    const link = await starsInvoiceLink(
      {
        orderId: "0f0f0f0f-0000-4000-8000-000000000001",
        no: 17,
        dueMinor: 500000,
        currency: "KZT",
        chatId: CHAT,
      },
      starsFor,
      async (p) => {
        seen.push(p);
        return "https://t.me/$invoice";
      },
    );
    expect(link).toBe("https://t.me/$invoice");
    expect(seen[0]).toMatchObject({
      currency: "XTR",
      prices: [{ label: "№17", amount: 500 }],
      payload: starsPayload("0f0f0f0f-0000-4000-8000-000000000001", CHAT),
    });
    expect(
      await starsInvoiceLink(
        {
          orderId: "0f0f0f0f-0000-4000-8000-000000000001",
          no: 17,
          dueMinor: 500000,
          currency: "USD",
          chatId: CHAT,
        },
        starsFor,
        async () => "nope",
      ),
    ).toBeNull();
  });

  it("payLinker отдаёт звёзды только там, где они подключены", async () => {
    const notReady = async () => ({ ready: false as const });
    const deps = {
      robokassa: notReady,
      prodamus: notReady,
      kaspi: notReady,
    } as unknown as PayLinkDeps;
    const ctx = { appUrl: "https://x.test", tenant: { id: A } };
    const o = { orderId: "o", no: 1, kind: "stars", dueMinor: 1000, currency: "KZT" };
    expect(await payLinker(ctx, deps)(o)).toBeNull();
    expect(await payLinker(ctx, { ...deps, stars: async () => "https://t.me/$s" })(o)).toBe(
      "https://t.me/$s",
    );
  });

  it("способ «звёзды» добавляется один раз и только с модулем", () => {
    const facts = { methods: [{ kind: "transfer", country: "KZ" }] } as never;
    expect(withStars(facts, false)).toBe(facts);
    const on = withStars(facts, true);
    expect(on.methods.map((m) => m.kind)).toEqual(["transfer", "stars"]);
    expect(withStars(on, true).methods.length).toBe(2);
  });
});

describe("покупатель платит звёздами из чата", () => {
  const S = "b2b2b2b2-0000-4000-8000-000000000114";

  it("кнопка «Звёзды Telegram», счёт на долг, списание закрывает заказ", async () => {
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [S]);
    await pg.query(
      `insert into v4.payment_methods (bot_id, kind, country, currency, details)
       values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold')`,
      [S],
    );
    const pid = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, 'Курс', 'file', 1500000, false) returning id",
        [S],
      )
    ).rows[0]!.id;
    const sdb = () => pgliteV4(pg, { botId: S });
    const facts = withStars(await v4ShopFacts(sdb(), S), true);
    const shop = buttonShop({ vertical: "courses" } as never, facts, {
      pickup: true,
      delivery: true,
      zones: [],
      dates: [],
      today: todayInTz("Asia/Almaty"),
    });
    const invoices: Record<string, unknown>[] = [];
    const notReady = async () => ({ ready: false as const });
    const linker = payLinker(
      { appUrl: "https://frogflow.tech", tenant: { id: S } },
      {
        robokassa: notReady,
        prodamus: notReady,
        kaspi: notReady,
        stars: (o) =>
          starsInvoiceLink({ ...o, chatId: CHAT }, starsFor, async (p) => {
            invoices.push(p);
            return "https://t.me/$invoice-1";
          }),
      },
    );
    const seen: CardPost[] = [];
    let n = 0;
    const tap = (t: ShopEvent["tap"]) =>
      runShopHook(sdb(), {
        botId: S,
        shop,
        payLink: linker,
        send: async (m) => {
          seen.push(m);
          return { outcome: "sent" as const, messageId: `m${seen.length}` };
        },
        event: {
          eventId: `st-${++n}`,
          channel: "telegram",
          chatId: CHAT,
          windowOpen: true,
          tap: t,
        },
      });
    const press = (data: string) => tap({ kind: "button", data });
    await tap({ kind: "start" });
    await press(`open:${pid}`);
    await press("lang:ru");
    await press("country:KZ");
    const choose = seen.at(-1)!;
    expect(choose.buttons.map((b) => b.label)).toContain("Звёзды Telegram");
    await press("pay:stars");
    const card = seen.at(-1)!;
    expect(orderActOf(card.buttons[0]!.data)?.act ?? card.buttons[0]!.data).toBe("paynow");
    await press(card.buttons[0]!.data);
    expect(seen.at(-1)!.buttons[0]!.url).toBe("https://t.me/$invoice-1");
    expect(invoices[0]).toMatchObject({ currency: "XTR", prices: [{ amount: 1500 }] });

    const payload = String(invoices[0]!.payload);
    const orderId = parseStarsPayload(payload)!.orderId;
    const q = {
      id: "q",
      from: { id: Number(CHAT) },
      currency: "XTR",
      total_amount: 1500,
      invoice_payload: payload,
    };
    expect(await preCheckoutOk(sdb(), S, q, starsFor)).toBe(true);
    expect(
      await recordStarsPayment(sdb(), S, Number(CHAT), {
        currency: "XTR",
        total_amount: 1500,
        invoice_payload: payload,
        telegram_payment_charge_id: "tg-flow-1",
      }),
    ).toBe("recorded");
    const status = await pg.query<{ status: string; pay_kind: string }>(
      "select status, pay_kind from v4.orders where id = $1",
      [orderId],
    );
    expect(status.rows[0]).toEqual({ status: "fulfilled", pay_kind: "stars" });
    expect(await preCheckoutOk(sdb(), S, q, starsFor)).toBe(false);
  });
});
