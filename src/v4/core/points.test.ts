import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { closeOrder, recordPayment } from "./money/money";
import { pgliteV4, v4Db } from "../test/pg";
import {
  applyPoints,
  normalizePointsRate,
  orderPoints,
  pointsSettings,
  setPointsRates,
} from "./points";

/**
 * Баллы в чате (121, этап 9.1): процент списания магазина, не больше баланса и
 * суммы, одна запись на заказ при двух нажатиях, заказ с деньгами не меняется,
 * отмена возвращает баллы, оплата начисляет по проценту магазина, чужой магазин — отказ.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a121";
const B = "bbbbbbbb-0000-4000-8000-00000000b121";
let pg: PGlite;
let product = "";
let n = 0;

async function buyerWith(points: number) {
  const db = pgliteV4(pg, { botId: A });
  const buyerId = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: `b-${++n}`,
    country: "KZ",
  });
  if (points > 0)
    await pg.query(
      "insert into v4.points (bot_id, buyer_id, kind, delta, created_by) values ($1, $2, 'migrated', $3, 'test')",
      [A, buyerId, points],
    );
  return { db, buyerId };
}

async function orderFor(buyerId: string) {
  const db = pgliteV4(pg, { botId: A });
  const o = await placeOrder(db, {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [product],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  return o.value.id;
}

async function balance(buyerId: string) {
  const r = await pg.query<{ b: number }>("select v4.points_balance($1, $2) as b", [A, buyerId]);
  return Number(r.rows[0]!.b);
}

async function orderRow(id: string) {
  const r = await pg.query<{ total: string; used: number; disc: string }>(
    "select total_minor::text as total, points_used as used, points_discount_minor::text as disc from v4.orders where id = $1",
    [id],
  );
  return r.rows[0]!;
}

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const p = await saveProduct(pgliteV4(pg, { botId: A }), {
    botId: A,
    title: "Курс",
    kind: "file",
    priceMinor: 1_000_000,
  });
  if (!p.ok) throw new Error("product");
  product = p.value;
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("проценты баллов из панели", () => {
  it("0–100, запятая как точка; вне границ — отказ", () => {
    expect(normalizePointsRate("5,5")).toBe(5.5);
    expect(() => normalizePointsRate(101)).toThrow(RangeError);
    expect(() => normalizePointsRate("abc")).toThrow(RangeError);
  });

  it("сохраняются и читаются; чужой магазин не меняется", async () => {
    const db = pgliteV4(pg, { botId: A });
    expect(await setPointsRates(db, { botId: A, earnPct: 5, redeemPct: 30 })).toEqual({
      earnPct: 5,
      redeemPct: 30,
    });
    const s = await pointsSettings(db, A);
    expect(s).toMatchObject({ earnPct: 5, redeemPct: 30, baseCurrency: "KZT" });
    await expect(
      setPointsRates(pgliteV4(pg, { botId: B }), { botId: A, earnPct: 50, redeemPct: 50 }),
    ).rejects.toThrow(/foreign_bot/);
    expect((await pointsSettings(db, A))?.earnPct).toBe(5);
  });
});

describe("списание на заказ из чата", () => {
  it("не больше процента магазина: 10 000 ₸, 30 % → 3 000 баллов из 5 000", async () => {
    const { db, buyerId } = await buyerWith(5000);
    const orderId = await orderFor(buyerId);
    expect(await orderPoints(db, A, orderId)).toMatchObject({
      balance: 5000,
      used: 0,
      canPoints: 3000,
      canMinor: 300_000,
    });
    const r = await applyPoints(db, { botId: A, orderId, by: "buyer" });
    expect(r).toEqual({ ok: true, points: 3000, discountMinor: 300_000, totalMinor: 700_000 });
    expect(await orderRow(orderId)).toEqual({ total: "700000", used: 3000, disc: "300000" });
    expect(await balance(buyerId)).toBe(2000);
    const ev = await pg.query<{ detail: { points: number } }>(
      "select detail from v4.order_events where order_id = $1 and kind = 'points'",
      [orderId],
    );
    expect(ev.rows.map((x) => x.detail.points)).toEqual([3000]);
  });

  it("не больше баланса", async () => {
    const { db, buyerId } = await buyerWith(120);
    const orderId = await orderFor(buyerId);
    const r = await applyPoints(db, { botId: A, orderId, by: "buyer" });
    expect(r).toMatchObject({ ok: true, points: 120, discountMinor: 12_000 });
    expect(await balance(buyerId)).toBe(0);
  });

  it("два нажатия одновременно — одно списание", async () => {
    const { db, buyerId } = await buyerWith(1000);
    const orderId = await orderFor(buyerId);
    const [x, y] = await Promise.all([
      applyPoints(db, { botId: A, orderId, by: "buyer" }),
      applyPoints(db, { botId: A, orderId, by: "buyer" }),
    ]);
    expect([x.ok, y.ok].filter(Boolean)).toHaveLength(1);
    expect(await balance(buyerId)).toBe(0);
    expect((await orderRow(orderId)).used).toBe(1000);
  });

  it("баллов нет — кнопки нет и списания нет", async () => {
    const { db, buyerId } = await buyerWith(0);
    const orderId = await orderFor(buyerId);
    expect((await orderPoints(db, A, orderId)).canPoints).toBe(0);
    expect(await applyPoints(db, { botId: A, orderId, by: "buyer" })).toEqual({
      ok: false,
      reason: "nothing",
    });
  });

  it("заказ с деньгами не меняется", async () => {
    const { db, buyerId } = await buyerWith(1000);
    const orderId = await orderFor(buyerId);
    const paid = await recordPayment(db, {
      botId: A,
      orderId,
      amountMinor: 100_000,
      currency: "KZT",
      method: "kaspi",
      externalRef: `part-${orderId}`,
      by: "test",
    });
    expect(paid.ok).toBe(true);
    expect(await applyPoints(db, { botId: A, orderId, by: "buyer" })).toEqual({
      ok: false,
      reason: "locked",
    });
    expect(await balance(buyerId)).toBe(1000);
  });

  it("отмена возвращает списанные баллы", async () => {
    const { db, buyerId } = await buyerWith(500);
    const orderId = await orderFor(buyerId);
    await applyPoints(db, { botId: A, orderId, by: "buyer" });
    expect(await balance(buyerId)).toBe(0);
    const c = await closeOrder(db, {
      botId: A,
      orderId,
      status: "cancelled",
      reason: "передумала",
      by: "buyer",
    });
    expect(c.ok).toBe(true);
    expect(await balance(buyerId)).toBe(500);
  });

  it("полная оплата начисляет по проценту магазина от суммы после баллов", async () => {
    const { db, buyerId } = await buyerWith(1000);
    const orderId = await orderFor(buyerId);
    await applyPoints(db, { botId: A, orderId, by: "buyer" }); // −1000 → к оплате 9 000 ₸
    const paid = await recordPayment(db, {
      botId: A,
      orderId,
      amountMinor: 900_000,
      currency: "KZT",
      method: "kaspi",
      externalRef: `full-${orderId}`,
      by: "test",
    });
    expect(paid.ok).toBe(true);
    expect(await balance(buyerId)).toBe(450); // 5 % от 9 000
  });
});
