import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { createOrder, submitReceipt } from "@/v4/core/money/money";
import { v4OrderRaw, v4OrderViewOf } from "./v4-order.server";

/**
 * Страница заказа сайта магазина v4 (вопрос 3, 13.12): состояние, состав, сумма,
 * реквизиты перевода страны заказа, «Оплатить онлайн» при шлюзе, чек.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000016b1";
let pg: PGlite;
let orderId: string;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  await pg.query(
    "insert into v4.payment_methods (bot_id, kind, country, currency, details) values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold 4400 …')",
    [A],
  );
  const pid = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Гайд', 'file', 250000) returning id",
      [A],
    )
  ).rows[0]!.id;
  const buyer = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country) values ($1, 'KZ') returning id",
      [A],
    )
  ).rows[0]!.id;
  const o = await createOrder(pgliteV4(pg, { botId: A }), {
    botId: A,
    buyerId: buyer,
    country: "KZ",
    productIds: [pid],
    by: "web",
  });
  if (!o.ok) throw new Error(o.code);
  orderId = o.value.id;
}, 60_000);
afterAll(async () => pg.close());

const links = { payUrl: "https://app.test/api/v4/pay/x/y?t=z", cabinetUrl: null };

describe("страница заказа сайта v4", () => {
  it("ждёт оплаты: сумма, состав, реквизиты страны заказа; без шлюза «Оплатить» нет", async () => {
    const raw = await v4OrderRaw(pgliteV4(pg, { botId: A }), A, orderId);
    const view = v4OrderViewOf(raw!, links);
    expect(view).toMatchObject({
      status: "awaiting_payment",
      total: 2500,
      due: 2500,
      currency: "KZT",
      items: [{ name: "Гайд", qty: 1 }],
      transfer: "Kaspi Gold 4400 …",
      payUrl: null,
      receipt: null,
    });
  });

  it("онлайн-шлюз страны — «Оплатить онлайн» ведёт на страницу шлюзов", async () => {
    await pg.query(
      "insert into v4.payment_methods (bot_id, kind, country, currency) values ($1, 'robokassa', 'KZ', 'KZT')",
      [A],
    );
    const raw = await v4OrderRaw(pgliteV4(pg, { botId: A }), A, orderId);
    expect(v4OrderViewOf(raw!, links).payUrl).toBe(links.payUrl);
  });

  it("чек прислан — «на проверке», реквизиты и «Оплатить» скрыты", async () => {
    const r = await submitReceipt(pgliteV4(pg, { botId: A }), {
      botId: A,
      orderId,
      storagePath: `${A}/receipt-x`,
      fingerprint: "a".repeat(64),
      by: "web",
    });
    expect(r.ok).toBe(true);
    const raw = await v4OrderRaw(pgliteV4(pg, { botId: A }), A, orderId);
    const view = v4OrderViewOf(raw!, links);
    expect(view).toMatchObject({
      status: "awaiting_confirmation",
      receipt: "waiting",
      transfer: null,
      payUrl: null,
    });
  });

  it("чужой магазин заказ не видит", async () => {
    const B = "aaaaaaaa-0000-4000-8000-0000000016b2";
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [B]);
    expect(await v4OrderRaw(pgliteV4(pg, { botId: B }), B, orderId)).toBeNull();
  });
});
