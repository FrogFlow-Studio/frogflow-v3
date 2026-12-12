import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOrder, recordPayment, refund } from "../core/money/money";
import { notificationLine } from "../jobs/notify";
import { pgliteV4, v4Db } from "../test/pg";
import { giftOffers, redeemGift } from "./gifts";

/**
 * Продажа сертификата магазином на v4 (111, разбор 19.6): товар вида gift.
 * Оплата закрыла заказ → код на номинал, одно уведомление покупателю.
 * Повтор выдачи второго кода не даёт; возврат обнуляет остаток кода.
 */
const A = "a1110000-0000-4000-8000-000000000111";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
let giftProduct = "";

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const p = await pg.query<{ save_product: string }>(
    "select v4.save_product($1, 'Сертификат 5000', 'gift', 500000)",
    [A],
  );
  giftProduct = p.rows[0]!.save_product;
}, 60_000);
afterAll(async () => pg?.close());

async function buyer(name: string): Promise<string> {
  const row = await pg.query<{ id: string }>(
    "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', $2) returning id",
    [A, name],
  );
  return row.rows[0]!.id;
}

async function paidGiftOrder(buyerId: string, ref: string): Promise<string> {
  const order = await createOrder(db(), {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [giftProduct],
    by: "web",
  });
  if (!order.ok) throw new Error(order.code);
  const paid = await recordPayment(db(), {
    botId: A,
    orderId: order.value.id,
    amountMinor: 500000,
    currency: "KZT",
    method: "transfer",
    externalRef: ref,
    by: "seller",
  });
  if (!paid.ok) throw new Error(paid.code);
  return order.value.id;
}

const codesOf = async (orderId: string) =>
  (
    await pg.query<{ code: string; face_minor: number; balance_minor: number; currency: string }>(
      "select code, face_minor, balance_minor, currency from v4.gift_codes where order_id = $1",
      [orderId],
    )
  ).rows;

describe("сертификат как товар (19.6)", () => {
  it("сертификат без номинала, со складом или вещью не сохраняется", async () => {
    for (const sql of [
      "select v4.save_product($1, 'Ноль', 'gift', 0)",
      "select v4.save_product($1, 'Склад', 'gift', 1000, null, null, true)",
      "select v4.save_product($1, 'Вещь', 'gift', 1000, null, null, false, true)",
    ])
      await expect(pg.query(sql, [A])).rejects.toThrow(/v4:bad_status/);
  });

  it("на продажу — только активные сертификаты, с номиналом и валютой магазина", async () => {
    await pg.query(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Курс', 'file', 1000)",
      [A],
    );
    const archived = await pg.query<{ save_product: string }>(
      "select v4.save_product($1, 'Старый', 'gift', 100000)",
      [A],
    );
    await pg.query(
      "update v4.products set status = 'archived', archived_at = now() where id = $1",
      [archived.rows[0]!.save_product],
    );
    expect(await giftOffers(db(), A)).toEqual([
      { id: giftProduct, title: "Сертификат 5000", priceMinor: 500000, currency: "KZT" },
    ]);
  });

  it("оплата даёт один код на номинал, повтор выдачи второго не даёт", async () => {
    const who = await buyer("Дарина");
    const order = await paidGiftOrder(who, "gift-pay-1");
    const codes = await codesOf(order);
    expect(codes).toHaveLength(1);
    expect(codes[0]).toMatchObject({ face_minor: 500000, balance_minor: 500000, currency: "KZT" });
    expect(codes[0]!.code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
    await pg.query("select v4.grant_access_for_order($1, $2, 'test')", [A, order]);
    expect(await codesOf(order)).toHaveLength(1);
    const notes = await pg.query<{ kind: string; params: { code: string; buyer_id: string } }>(
      "select kind, params from v4.notifications where bot_id = $1 and kind = 'gift_sold'",
      [A],
    );
    expect(notes.rows).toHaveLength(1);
    expect(notes.rows[0]!.params).toMatchObject({ code: codes[0]!.code, buyer_id: who });
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const line = notificationLine(
        {
          id: 1,
          botId: A,
          audience: "buyer",
          kind: "gift_sold",
          caseId: null,
          orderId: order,
          params: notes.rows[0]!.params,
        },
        lang,
      );
      expect(line).toContain(codes[0]!.code);
      expect(line).toContain("5000.00 KZT");
    }
    const access = await pg.query("select 1 from v4.access where order_id = $1", [order]);
    expect(access.rows).toHaveLength(0);
    const status = await pg.query<{ status: string }>(
      "select status from v4.orders where id = $1",
      [order],
    );
    expect(status.rows[0]!.status).toBe("fulfilled");
  });

  it("код гасит и другой покупатель (подарок), неоплаченный заказ кода не даёт", async () => {
    const giver = await buyer("Даритель");
    const friend = await buyer("Друг");
    const order = await paidGiftOrder(giver, "gift-pay-2");
    const code = (await codesOf(order))[0]!.code;
    const unpaid = await createOrder(db(), {
      botId: A,
      buyerId: friend,
      country: "KZ",
      productIds: [giftProduct],
      by: "web",
    });
    if (!unpaid.ok) throw new Error(unpaid.code);
    expect(await codesOf(unpaid.value.id)).toHaveLength(0);
    const used = await redeemGift(db(), {
      botId: A,
      code,
      orderId: unpaid.value.id,
      buyerId: friend,
      servedBy: "v4",
    });
    expect(used).toEqual({ ok: true, amountMinor: 500000 });
  });

  it("возврат обнуляет остаток кода этого заказа", async () => {
    const who = await buyer("Вернул");
    const order = await paidGiftOrder(who, "gift-pay-3");
    const back = await refund(db(), {
      botId: A,
      orderId: order,
      amountMinor: 500000,
      reason: "передумал",
      externalRef: "gift-back-3",
      by: "seller",
    });
    if (!back.ok) throw new Error(String(back.code));
    expect((await codesOf(order))[0]!.balance_minor).toBe(0);
  });
});
