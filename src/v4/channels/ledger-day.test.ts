import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sha256Hex } from "@/lib/hash";
import { receiptHint } from "../agent/gates";
import { pgliteV4, v4Db } from "../test/pg";
import { closeOrder, createOrder, decideReceipt, recordPayment, refund } from "../core/money/money";
import { listOrders, recordPlatformPayment, salesDays } from "../core/platform";
import { sellerOrderLine } from "../screens/order-line";
import { moneyWord } from "./card";
import type { CheckoutShop } from "./checkout-card";
import { emptyMemory, shopTurn } from "./shop-turn";

/**
 * Книга среды. Покупатель и продавец видят одну сумму из книги.
 * Модель оплату не подтверждает.
 */

const A = "eeeeeeee-0000-4000-8000-000000000043";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "kaspi", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

let pg: PGlite;
let productId = "";
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);

async function face(orderId: string): Promise<string> {
  const turn = await shopTurn(db(), {
    botId: A,
    channel: "telegram",
    chatId: "buyer",
    shop,
    memory: { ...emptyMemory(), orderId },
    tap: { kind: "refresh" },
  });
  return turn.delivery && "card" in turn.delivery ? turn.delivery.card.text : "";
}

async function sellerLine(orderId: string, lang: "ru" | "kk" | "en" | "uz" = "ru") {
  const row = (await listOrders(db(), A)).find((o) => o.orderId === orderId);
  if (!row) throw new Error("order");
  return sellerOrderLine(
    { ...row, moneyState: row.moneyState as "unpaid" | "partial" | "paid" | "overpaid" },
    lang,
  );
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  productId = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Тетрадь', 'file', 5000) returning id",
      [A],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

describe("книга: одна сумма у покупателя и продавца", () => {
  it("задаток, долг, полная оплата и переплата читаются из книги", async () => {
    const buyer = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [A])
    ).rows[0]!.id;
    const made = await createOrder(db(), {
      botId: A,
      buyerId: buyer,
      country: "KZ",
      productIds: [productId],
      by: "bot",
    });
    if (!made.ok) throw new Error(made.code);
    const orderId = made.value.id;

    const part = await recordPayment(db(), {
      botId: A,
      orderId,
      amountMinor: 2000,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-part",
      by: "seller",
    });
    if (!part.ok) throw new Error(part.code);
    const book = await pg.query<{ paid: string }>(
      `select coalesce(sum(amount_minor), 0)::text paid from v4.ledger
       where order_id = $1 and currency = 'KZT' and book = 'sales'
         and kind in ('payment', 'refund', 'chargeback', 'correction')`,
      [orderId],
    );
    expect(book.rows[0]!.paid).toBe("2000");
    const buyerPart = await face(orderId);
    const sellerPart = await sellerLine(orderId);
    expect(buyerPart).toContain("Задаток");
    expect(buyerPart).toContain("20.00 KZT");
    expect(buyerPart).toContain("30.00 KZT");
    expect(buyerPart).not.toContain("Оплачено");
    expect(sellerPart).toContain("Задаток");
    expect(sellerPart).toContain("20.00 KZT");
    expect(sellerPart).toContain("30.00 KZT");

    const full = await recordPayment(db(), {
      botId: A,
      orderId,
      amountMinor: 3000,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-full",
      by: "seller",
    });
    if (!full.ok) throw new Error(full.code);
    const events = await pg.query<{ kind: string; amount: string; ref: string }>(
      `select kind, detail->>'amount_minor' amount, detail->>'external_ref' ref
       from v4.order_events where order_id = $1 and kind in ('payment', 'paid') order by id`,
      [orderId],
    );
    const pay = events.rows.find((e) => e.kind === "payment" && e.ref === "pay-full");
    const paidAt = events.rows.findIndex((e) => e.kind === "paid");
    const payAt = events.rows.findIndex((e) => e.ref === "pay-full");
    expect(pay).toMatchObject({ amount: "3000", ref: "pay-full" });
    expect(payAt).toBeGreaterThan(-1);
    expect(payAt).toBeLessThan(paidAt);
    const buyerPaid = await face(orderId);
    expect(buyerPaid).toContain("Оплачено");
    expect(buyerPaid).toContain("50.00 KZT");

    await recordPayment(db(), {
      botId: A,
      orderId,
      amountMinor: 1000,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-over",
      by: "seller",
    });
    const buyerOver = await face(orderId);
    const sellerOver = await sellerLine(orderId);
    expect(buyerOver).toContain("Переплата");
    expect(buyerOver).toContain("60.00 KZT");
    expect(buyerOver).toContain("10.00 KZT");
    expect(sellerOver).toContain("Переплата");
    expect(sellerOver).toContain("60.00 KZT");
    expect(sellerOver).toContain("10.00 KZT");

    const back = await refund(db(), {
      botId: A,
      orderId,
      amountMinor: 2000,
      reason: "вернули лишнее",
      externalRef: "ref-1",
      by: "seller",
    });
    expect(back.ok).toBe(true);
    const lines = await pg.query<{ kind: string; amount: string; note: string | null }>(
      "select kind, amount_minor::text amount, note from v4.ledger where order_id = $1 order by id",
      [orderId],
    );
    expect(lines.rows.filter((r) => r.kind === "payment").map((r) => r.amount)).toEqual([
      "2000",
      "3000",
      "1000",
    ]);
    expect(lines.rows.find((r) => r.kind === "refund")).toMatchObject({
      amount: "-2000",
      note: "вернули лишнее",
    });
    const access = await pg.query<{ status: string }>(
      "select status from v4.access where order_id = $1",
      [orderId],
    );
    expect(access.rows.map((r) => r.status)).toEqual(["revoked"]);
  });

  it("чужая валюта — обе суммы, одно дело, выдачи нет; повтор номера не двоит", async () => {
    const buyer = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [A])
    ).rows[0]!.id;
    const made = await createOrder(db(), {
      botId: A,
      buyerId: buyer,
      country: "KZ",
      productIds: [productId],
      by: "bot",
    });
    if (!made.ok) throw new Error(made.code);
    const pay = async () =>
      recordPayment(db(), {
        botId: A,
        orderId: made.value.id,
        amountMinor: 100,
        currency: "USD",
        method: "transfer",
        externalRef: "usd-1",
        by: "gateway",
      });
    const first = await pay();
    const second = await pay();
    if (!first.ok || !second.ok) throw new Error("pay");
    expect(first.value.currencyMismatch).toBe(true);
    expect(second.value.duplicate).toBe(true);
    const text = await face(made.value.id);
    expect(text).toContain("0.00 KZT");
    expect(text).toContain("1.00 USD");
    expect(text).not.toContain("Оплачено");
    const rows = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.ledger where order_id = $1 and external_ref = 'usd-1'",
      [made.value.id],
    );
    const cases = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.cases where order_id = $1 and kind = 'currency_mismatch'",
      [made.value.id],
    );
    const access = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.access where order_id = $1",
      [made.value.id],
    );
    expect(rows.rows[0]!.n).toBe("1");
    expect(cases.rows[0]!.n).toBe("1");
    expect(access.rows[0]!.n).toBe("0");
  });

  it("отмена: ссылка жива, поздний платёж — одно дело, ноль выдач, одна строка", async () => {
    const buyer = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [A])
    ).rows[0]!.id;
    const made = await createOrder(db(), {
      botId: A,
      buyerId: buyer,
      country: "KZ",
      productIds: [productId],
      by: "bot",
    });
    if (!made.ok) throw new Error(made.code);
    await db().call("issue_pay_link", {
      p_bot_id: A,
      p_order_id: made.value.id,
      p_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    });
    const held = await db().call("cancel_by_buyer", {
      p_bot_id: A,
      p_buyer_id: buyer,
      p_order_no: made.value.no,
    });
    expect(held[0]?.cancel_by_buyer).toBe("link_open");
    const closed = await closeOrder(db(), {
      botId: A,
      orderId: made.value.id,
      status: "cancelled",
      reason: "покупатель отказался",
      by: "seller",
    });
    expect(closed.ok).toBe(true);
    const links = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.pay_links where order_id = $1",
      [made.value.id],
    );
    expect(links.rows[0]!.n).toBe("1");
    const jobsBefore = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.jobs where bot_id = $1 and kind = 'deliver'",
      [A],
    );
    const late = await recordPayment(db(), {
      botId: A,
      orderId: made.value.id,
      amountMinor: 5000,
      currency: "KZT",
      method: "kaspi",
      externalRef: "late-1",
      by: "gateway",
    });
    const lateAgain = await recordPayment(db(), {
      botId: A,
      orderId: made.value.id,
      amountMinor: 5000,
      currency: "KZT",
      method: "kaspi",
      externalRef: "late-1",
      by: "gateway",
    });
    if (!late.ok || !lateAgain.ok) throw new Error("late");
    expect(late.value.orderClosed).toBe(true);
    expect(lateAgain.value.duplicate).toBe(true);
    const ledger = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.ledger where order_id = $1 and external_ref = 'late-1'",
      [made.value.id],
    );
    const cases = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.cases where order_id = $1 and kind = 'payment_on_closed'",
      [made.value.id],
    );
    const access = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.access where order_id = $1",
      [made.value.id],
    );
    const jobs = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.jobs where bot_id = $1 and kind = 'deliver'",
      [A],
    );
    expect(ledger.rows[0]!.n).toBe("1");
    expect(cases.rows[0]!.n).toBe("1");
    expect(access.rows[0]!.n).toBe("0");
    expect(jobs.rows[0]!.n).toBe(jobsBefore.rows[0]!.n);
    const text = await face(made.value.id);
    expect(text).not.toMatch(/урок открыт/i);
  });

  it("чек — фото и хеш; оплачено только после принятия, без подсказки модели", async () => {
    const buyer = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [A])
    ).rows[0]!.id;
    const made = await createOrder(db(), {
      botId: A,
      buyerId: buyer,
      country: "KZ",
      productIds: [productId],
      by: "bot",
    });
    if (!made.ok) throw new Error(made.code);
    const bytes = new Uint8Array([9, 8, 7, 6]);
    const stored = new Map<string, Uint8Array>();
    const sent = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "buyer",
      shop,
      memory: { ...emptyMemory(), orderId: made.value.id },
      tap: { kind: "photo", bytes },
      saveProof: async (path, body) => {
        stored.set(path, body);
      },
    });
    const waiting = sent.delivery && "card" in sent.delivery ? sent.delivery.card.text : "";
    expect(waiting).toContain("Не оплачено");
    expect(waiting).not.toContain("Оплачено");
    expect(receiptHint({}, "похоже на 50")).toBeNull();
    const fingerprint = sha256Hex(bytes);
    const path = `${A}/receipt-${fingerprint}`;
    expect(Array.from(stored.get(path) ?? [])).toEqual(Array.from(bytes));
    const receipt = await pg.query<{ fingerprint: string; path: string; n: number | null }>(
      "select fingerprint, storage_path path, octet_length(body)::int n from v4.receipts where order_id = $1",
      [made.value.id],
    );
    expect(receipt.rows[0]?.fingerprint).toBe(fingerprint);
    expect(receipt.rows[0]?.path).toBe(path);
    expect(receipt.rows[0]!.n).toBeNull();
    const decided = await decideReceipt(db(), {
      botId: A,
      receiptId: (
        await pg.query<{ id: string }>("select id from v4.receipts where order_id = $1", [
          made.value.id,
        ])
      ).rows[0]!.id,
      accept: true,
      amountMinor: 5000,
      by: "seller",
    });
    expect(decided.ok && decided.value.becamePaid).toBe(true);
    const paidEvent = await pg.query<{ ref: string }>(
      `select detail->>'external_ref' ref from v4.order_events
       where order_id = $1 and kind = 'payment' order by id desc limit 1`,
      [made.value.id],
    );
    expect(paidEvent.rows[0]!.ref.startsWith("receipt:")).toBe(true);
    expect(await face(made.value.id)).toContain("Оплачено");
  });

  it("тот же чек на второй заказ — не тишина: покупателю пояснение, продавцу дело (14.4)", async () => {
    const buyer = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [A])
    ).rows[0]!.id;
    const order = async () => {
      const m = await createOrder(db(), {
        botId: A,
        buyerId: buyer,
        country: "KZ",
        productIds: [productId],
        by: "bot",
      });
      if (!m.ok) throw new Error(m.code);
      return m.value.id;
    };
    const first = await order();
    const second = await order();
    const bytes = new Uint8Array([4, 4, 1, 4]);
    const send = (orderId: string) =>
      shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: "repeat-buyer",
        shop,
        memory: { ...emptyMemory(), orderId, messageId: "77" },
        tap: { kind: "photo", bytes },
        saveProof: async () => {},
      });
    await send(first);
    const again = await send(second);
    expect(again.delivery?.op).toBe("send");
    const text = again.delivery && "card" in again.delivery ? again.delivery.card.text : "";
    expect(text).toContain("Этот чек уже получен");
    const onSecond = await pg.query("select 1 from v4.receipts where order_id = $1", [second]);
    expect(onSecond.rows).toHaveLength(0);
    const cases = await pg.query<{ n: number }>(
      `select count(*)::int n from v4.cases
       where bot_id = $1 and order_id = $2 and detail->>'reason' = 'receipt_repeat'`,
      [A, second],
    );
    expect(cases.rows[0]!.n).toBe(1);
    await send(second);
    const twice = await pg.query<{ n: number }>(
      `select count(*)::int n from v4.cases
       where bot_id = $1 and order_id = $2 and detail->>'reason' = 'receipt_repeat'`,
      [A, second],
    );
    expect(twice.rows[0]!.n).toBe(1);
  });

  it("счёт платформы не входит в деньги дня магазина", async () => {
    const before = await salesDays(svc(), A);
    const salesBefore = before.reduce((s, d) => s + d.amountMinor, 0);
    const inv = await pg.query<{ id: string }>(
      `insert into v4.invoices (bot_id, period, tariff, tariff_minor, currency)
       values ($1, '2026-12-01', 'pro', 900000, 'KZT') returning id`,
      [A],
    );
    const pay = await recordPlatformPayment(svc(), {
      botId: A,
      invoiceId: inv.rows[0]!.id,
      amountMinor: 900_000,
      currency: "KZT",
      externalRef: "bill-week",
      by: "operator",
    });
    if (!pay.ok) throw new Error(pay.code);
    const book = await pg.query<{ book: string }>("select book from v4.ledger where id = $1", [
      pay.value.entryId,
    ]);
    expect(book.rows[0]!.book).toBe("billing");
    const after = await salesDays(svc(), A);
    expect(after.reduce((s, d) => s + d.amountMinor, 0)).toBe(salesBefore);
  });

  it("слово задатка одно на четырёх языках", () => {
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const word = moneyWord("partial", lang);
      const line = sellerOrderLine(
        {
          no: 3,
          paidMinor: 2000,
          dueMinor: 3000,
          totalMinor: 5000,
          currency: "KZT",
          moneyState: "partial",
        },
        lang,
      );
      expect(line).toContain(word);
      expect(line).toContain("20.00 KZT");
      expect(
        sellerOrderLine(
          {
            no: 3,
            paidMinor: 6000,
            dueMinor: 0,
            totalMinor: 5000,
            currency: "KZT",
            moneyState: "overpaid",
          },
          lang,
        ),
      ).toContain(moneyWord("overpaid", lang));
    }
  });
});
