import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../../test/pg";
import { issueGift, redeemGift } from "../../seller/gifts";
import { createOrder } from "./money";
import {
  sellerCancelOrder,
  sellerOrderState,
  sellerRecordPayment,
  sellerRefund,
} from "./seller-actions";

/**
 * Действия продавца по заказу v4 (162): отмена, оплата вручную, возврат с
 * «товар на склад». Как в панели v3: оплаченное не отменяется без возврата,
 * полный возврат возвращает сертификат, склад — один раз.
 */
const A = "a1620000-0000-4000-8000-000000000162";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
let course: string;
let vase: string;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  course = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Курс', 'file', 100000) returning id",
      [A],
    )
  ).rows[0]!.id;
  vase = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, physical, track_stock) values ($1, 'Ваза', 'file', 400000, true, true) returning id",
      [A],
    )
  ).rows[0]!.id;
  await pg.query("select v4.move_stock($1, $2, 5, 'receipt', 'in:1', 'seller')", [A, vase]);
}, 60_000);
afterAll(async () => pg?.close());

async function buyer(name: string): Promise<string> {
  return (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', $2) returning id",
      [A, name],
    )
  ).rows[0]!.id;
}

async function courseOrder(buyerId: string): Promise<string> {
  const o = await createOrder(db(), {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [course],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  return o.value.id;
}

const onHand = async () =>
  (await pg.query<{ n: number }>("select v4.stock_on_hand($1, $2) n", [A, vase])).rows[0]!.n;
const events = async (orderId: string) =>
  (
    await pg.query<{ kind: string }>(
      "select kind from v4.order_events where order_id = $1 order by id",
      [orderId],
    )
  ).rows.map((r) => r.kind);

describe("действия продавца по заказу v4", () => {
  it("отмена: причина обязательна, второй клик — already, оплаченный — сначала возврат", async () => {
    const order = await courseOrder(await buyer("Отмена"));
    expect(
      await sellerCancelOrder(db(), { botId: A, orderId: order, reason: "  ", by: "seller" }),
    ).toEqual({ ok: false, code: "reason_required" });
    expect(
      await sellerCancelOrder(db(), {
        botId: A,
        orderId: order,
        reason: "Покупатель передумал",
        by: "seller",
      }),
    ).toEqual({ ok: true, value: true });
    expect(
      await sellerCancelOrder(db(), { botId: A, orderId: order, reason: "ещё раз", by: "seller" }),
    ).toEqual({ ok: false, code: "already" });
    expect((await sellerOrderState(db(), A, order))?.status).toBe("cancelled");
    // По отменённому оплату вручную не принимаем.
    expect(
      await sellerRecordPayment(db(), {
        botId: A,
        orderId: order,
        amountMinor: 100000,
        key: "k-closed",
        by: "seller",
      }),
    ).toEqual({ ok: false, code: "order_closed" });

    const paid = await courseOrder(await buyer("Задаток"));
    const part = await sellerRecordPayment(db(), {
      botId: A,
      orderId: paid,
      amountMinor: 30000,
      key: "k-part",
      by: "seller",
      note: "Наличными",
    });
    expect(part).toEqual({ ok: true, value: { becamePaid: false, dueMinor: 70000 } });
    expect(
      await sellerCancelOrder(db(), { botId: A, orderId: paid, reason: "Нет", by: "seller" }),
    ).toEqual({ ok: false, code: "refund_first" });
    const back = await sellerRefund(db(), {
      botId: A,
      orderId: paid,
      amountMinor: 30000,
      reason: "Вернул задаток",
      key: "r-part",
      restock: false,
      by: "seller",
    });
    expect(back.ok && back.value.full).toBe(true);
    expect(
      await sellerCancelOrder(db(), { botId: A, orderId: paid, reason: "Нет", by: "seller" }),
    ).toEqual({ ok: true, value: true });
  });

  it("оплата вручную: в валюте заказа, не больше долга, повтор клика — та же запись", async () => {
    const order = await courseOrder(await buyer("Наличные"));
    expect(
      await sellerRecordPayment(db(), {
        botId: A,
        orderId: order,
        amountMinor: 100001,
        key: "k-over",
        by: "seller",
      }),
    ).toEqual({ ok: false, code: "exceeds_due" });
    expect(
      await sellerRecordPayment(db(), {
        botId: A,
        orderId: order,
        amountMinor: 0,
        key: "k-zero",
        by: "seller",
      }),
    ).toEqual({ ok: false, code: "amount_not_positive" });
    const first = await sellerRecordPayment(db(), {
      botId: A,
      orderId: order,
      amountMinor: 100000,
      key: "k-full",
      by: "seller",
    });
    expect(first).toEqual({ ok: true, value: { becamePaid: true, dueMinor: 0 } });
    const again = await sellerRecordPayment(db(), {
      botId: A,
      orderId: order,
      amountMinor: 100000,
      key: "k-full",
      by: "seller",
    });
    expect(again).toEqual({ ok: false, code: "nothing_due" });
    const ledger = await pg.query<{ n: number; method: string; cur: string; ref: string }>(
      "select count(*)::int n, min(method) method, min(currency) cur, min(external_ref) ref from v4.ledger where order_id = $1 and kind = 'payment'",
      [order],
    );
    expect(ledger.rows[0]).toEqual({ n: 1, method: "manual", cur: "KZT", ref: "panel:k-full" });
    expect(await events(order)).toContain("payment");
  });

  it("возврат: не больше оплаченного, повтор клика — та же запись", async () => {
    const order = await courseOrder(await buyer("Возврат"));
    await sellerRecordPayment(db(), {
      botId: A,
      orderId: order,
      amountMinor: 100000,
      key: "p-1",
      by: "seller",
    });
    expect(
      await sellerRefund(db(), {
        botId: A,
        orderId: order,
        amountMinor: 100001,
        reason: "Брак",
        key: "r-over",
        restock: false,
        by: "seller",
      }),
    ).toEqual({ ok: false, code: "refund_exceeds_paid" });
    expect(
      await sellerRefund(db(), {
        botId: A,
        orderId: order,
        amountMinor: 1000,
        reason: "",
        key: "r-noreason",
        restock: false,
        by: "seller",
      }),
    ).toEqual({ ok: false, code: "reason_required" });
    const half = await sellerRefund(db(), {
      botId: A,
      orderId: order,
      amountMinor: 40000,
      reason: "Скидка за задержку",
      key: "r-half",
      restock: false,
      by: "seller",
    });
    const again = await sellerRefund(db(), {
      botId: A,
      orderId: order,
      amountMinor: 40000,
      reason: "Скидка за задержку",
      key: "r-half",
      restock: false,
      by: "seller",
    });
    expect(half.ok && again.ok && half.value.entryId === again.value.entryId).toBe(true);
    expect(half.ok && half.value.full).toBe(false);
    expect((await sellerOrderState(db(), A, order))?.paidMinor).toBe(60000);
  });

  it("полный возврат возвращает сертификат, частичный — нет (162)", async () => {
    const who = await buyer("Сертификат");
    await issueGift(db(), {
      botId: A,
      code: "G162",
      faceMinor: 30000,
      currency: "KZT",
      buyerId: null,
      servedBy: "v4",
    });
    const order = await courseOrder(who);
    expect(
      await redeemGift(db(), {
        botId: A,
        code: "G162",
        orderId: order,
        buyerId: who,
        servedBy: "v4",
      }),
    ).toEqual({ ok: true, amountMinor: 30000 });
    const balance = async () =>
      (
        await pg.query<{ b: number }>(
          "select balance_minor::int b from v4.gift_codes where bot_id = $1 and code = 'G162'",
          [A],
        )
      ).rows[0]!.b;
    expect(await balance()).toBe(0);
    await sellerRecordPayment(db(), {
      botId: A,
      orderId: order,
      amountMinor: 70000,
      key: "g-pay",
      by: "seller",
    });
    await sellerRefund(db(), {
      botId: A,
      orderId: order,
      amountMinor: 20000,
      reason: "Часть",
      key: "g-r1",
      restock: false,
      by: "seller",
    });
    expect(await balance()).toBe(0);
    const rest = await sellerRefund(db(), {
      botId: A,
      orderId: order,
      amountMinor: 50000,
      reason: "Остальное",
      key: "g-r2",
      restock: false,
      by: "seller",
    });
    expect(rest.ok && rest.value.full).toBe(true);
    expect(await balance()).toBe(30000);
    expect((await events(order)).filter((k) => k === "gift_returned")).toHaveLength(1);
  });

  it("товар на склад: только после возврата и один раз", async () => {
    const who = await buyer("Ваза");
    const placed = await pg.query<{ id: string }>(
      "select (v4.place_order($1, $2, 'KZ', array[$3]::uuid[])).id",
      [A, who, vase],
    );
    const order = placed.rows[0]!.id;
    expect(await onHand()).toBe(4);
    await sellerRecordPayment(db(), {
      botId: A,
      orderId: order,
      amountMinor: 400000,
      key: "v-pay",
      by: "seller",
    });
    const r = await sellerRefund(db(), {
      botId: A,
      orderId: order,
      amountMinor: 400000,
      reason: "Разбилась при доставке",
      key: "v-r",
      restock: true,
      by: "seller",
    });
    expect(r.ok && r.value).toMatchObject({ restocked: true, full: true });
    expect(await onHand()).toBe(5);
    const second = await sellerRefund(db(), {
      botId: A,
      orderId: order,
      amountMinor: 400000,
      reason: "Разбилась при доставке",
      key: "v-r",
      restock: true,
      by: "seller",
    });
    expect(second.ok && second.value.restocked).toBe(false);
    expect(await onHand()).toBe(5);
    expect((await sellerOrderState(db(), A, order))?.restocked).toBe(true);

    // Без возврата склад не трогается.
    const other = await pg.query<{ id: string }>(
      "select (v4.place_order($1, $2, 'KZ', array[$3]::uuid[])).id",
      [A, who, vase],
    );
    const none = await pg.query<{ r: boolean }>("select v4.restock_order($1, $2, 'seller') r", [
      A,
      other.rows[0]!.id,
    ]);
    expect(none.rows[0]!.r).toBe(false);
    expect(await onHand()).toBe(4);
  });
});
