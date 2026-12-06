import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordPayment } from "../core/money/money";
import { placeOrder, saveProduct, touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { dayCheck } from "./day-check";

/**
 * Сверка дня (061): пришло / по заказам / разница по валюте; недоплата, переплата и
 * оплата без заказа — строками; доплата по заказу, начатому вчера, — не расхождение;
 * возврат отдельно; пробный заказ не считается; чужой магазин книгу не видит.
 */
const A = "a7a7a7a7-0000-4000-8000-000000006101";
const B = "b7b7b7b7-0000-4000-8000-000000006102";
let pg: PGlite;
const orders: { id: string; no: number }[] = [];
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Almaty" }).format(new Date());

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query(
      "insert into v4.shops (bot_id, base_currency, timezone) values ($1, 'KZT', 'Asia/Almaty')",
      [bot],
    );
  const db = pgliteV4(pg, { botId: A });
  const product = await saveProduct(db, {
    botId: A,
    title: "Курс",
    kind: "file",
    priceMinor: 5000,
  });
  if (!product.ok) throw new Error(product.code);
  const buyerId = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: "day-check",
    country: "KZ",
    name: "Асель",
  });
  for (let i = 0; i < 5; i++) {
    const o = await placeOrder(db, {
      botId: A,
      buyerId,
      country: "KZ",
      productIds: [product.value],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    orders.push({ id: o.value.id, no: o.value.no });
  }
  // №2: 2000 позавчера (до начала дня), остальное сегодня.
  await pg.query(
    `insert into v4.ledger (bot_id, order_id, kind, amount_minor, currency, method, external_ref, created_by, created_at)
     values ($1, $2, 'payment', 2000, 'KZT', 'transfer', 'dc-before', 'seller', now() - interval '2 days')`,
    [A, orders[2]!.id],
  );
  await pg.query("update v4.orders set is_test = true where id = $1", [orders[4]!.id]);
  const pays: [number, number, string][] = [
    [0, 5000, "dc-0"],
    [1, 3000, "dc-1"],
    [2, 3000, "dc-2"],
    [3, 6000, "dc-3"],
    [4, 5000, "dc-test"],
  ];
  for (const [i, amount, ref] of pays) {
    const r = await recordPayment(db, {
      botId: A,
      orderId: orders[i]!.id,
      amountMinor: amount,
      currency: "KZT",
      method: "transfer",
      externalRef: ref,
      by: "seller",
    });
    if (!r.ok) throw new Error(r.code);
  }
  // Оплата без заказа и возврат по №0 — сегодня.
  await pg.query(
    `insert into v4.ledger (bot_id, kind, amount_minor, currency, method, external_ref, created_by)
     values ($1, 'payment', 700, 'KZT', 'manual', 'dc-orphan', 'seller')`,
    [A],
  );
  await pg.query(
    `insert into v4.ledger (bot_id, order_id, kind, amount_minor, currency, method, external_ref, created_by)
     values ($1, $2, 'refund', -1000, 'KZT', 'manual', 'dc-refund', 'seller')`,
    [A, orders[0]!.id],
  );
}, 120_000);
afterAll(async () => pg?.close());

describe("сверка дня v4", () => {
  it("пришло 17 700, по заказам 18 000, разница −300; три строки расхождений", async () => {
    const r = await dayCheck(pgliteV4(pg, { botId: A }), A, today);
    if (!r) throw new Error("нет сверки");
    expect(r.timezone).toBe("Asia/Almaty");
    expect(r.currencies).toEqual([
      { currency: "KZT", came: 17700, expected: 18000, diff: -300, refunds: -1000 },
    ]);
    expect(r.linesTotal).toBe(3);
    expect(r.lines).toEqual([
      {
        kind: "short",
        orderId: orders[1]!.id,
        no: orders[1]!.no,
        currency: "KZT",
        came: 3000,
        expected: 5000,
        diff: -2000,
        refs: ["dc-1"],
      },
      {
        kind: "over",
        orderId: orders[3]!.id,
        no: orders[3]!.no,
        currency: "KZT",
        came: 6000,
        expected: 5000,
        diff: 1000,
        refs: ["dc-3"],
      },
      {
        kind: "no_order",
        orderId: null,
        no: null,
        currency: "KZT",
        came: 700,
        expected: 0,
        diff: 700,
        refs: ["dc-orphan"],
      },
    ]);
  });

  it("вчера пусто; предел строк честно показывает, сколько всего", async () => {
    const db = pgliteV4(pg, { botId: A });
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    const y = await dayCheck(db, A, d.toISOString().slice(0, 10));
    expect(y?.currencies).toEqual([]);
    const one = await dayCheck(db, A, today, 1);
    expect(one?.lines).toHaveLength(1);
    expect(one?.linesTotal).toBe(3);
  });

  it("чужой магазин книгу A не видит", async () => {
    const r = await dayCheck(pgliteV4(pg, { botId: B }), A, today);
    expect(r === null || r.currencies.length === 0).toBe(true);
  });
});

describe("сверка дня v4: день по умолчанию", () => {
  it("без дня — сегодня по поясу магазина", async () => {
    const r = await dayCheck(pgliteV4(pg, { botId: A }), A, null);
    expect(r?.day).toBe(today);
    expect(r?.currencies[0]?.came).toBe(17700);
  });
});
