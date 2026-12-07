import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import {
  applyPromo,
  createPromo,
  listPromos,
  normalizePromoCode,
  orderPromo,
  setPromoActive,
} from "./promo";

/**
 * Промокоды v4 (047, опись 03.12: нужны AATeach и Копилке). Правила v3
 * (tests/promo-codes.test.ts): регистр и пробелы, процент с округлением,
 * фиксированная не больше суммы, «один раз на покупателя», отмена возвращает код.
 * Скидка — в истории заказа; после денег, ссылки шлюза или чека код не вводится.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a047";
const B = "bbbbbbbb-0000-4000-8000-00000000b047";
let pg: PGlite;
let product = "";
let productB = "";
let n = 0;

async function order(bot = A, ext = `buyer-${++n}`) {
  const db = pgliteV4(pg, { botId: bot });
  const buyerId = await touchBuyer(db, {
    botId: bot,
    channel: "telegram",
    externalId: ext,
    country: "KZ",
  });
  const o = await placeOrder(db, {
    botId: bot,
    buyerId,
    country: "KZ",
    productIds: [bot === A ? product : productB],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  return { db, orderId: o.value.id, buyerId };
}

async function promo(code: string, over: Partial<Parameters<typeof createPromo>[1]> = {}) {
  const r = await createPromo(pgliteV4(pg, { botId: A }), {
    botId: A,
    code,
    kind: "percent",
    value: 10,
    currency: null,
    maxUses: null,
    oncePerBuyer: false,
    expiresAt: null,
    by: "seller",
    ...over,
  });
  if (!r.ok) throw new Error(r.reason);
  return r.id;
}

async function total(orderId: string) {
  const r = await pg.query<{ total: string; disc: string }>(
    "select total_minor::text as total, promo_discount_minor::text as disc from v4.orders where id = $1",
    [orderId],
  );
  return r.rows[0]!;
}

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const a = await saveProduct(pgliteV4(pg, { botId: A }), {
    botId: A,
    title: "Курс",
    kind: "file",
    priceMinor: 1_234_500,
  });
  const b = await saveProduct(pgliteV4(pg, { botId: B }), {
    botId: B,
    title: "Курс B",
    kind: "file",
    priceMinor: 1_000_000,
  });
  if (!a.ok || !b.ok) throw new Error("product");
  product = a.value;
  productB = b.value;
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("код промокода", () => {
  it("верхний регистр, без пробелов по краям; кириллица — да (102), короткий — нет", () => {
    expect(normalizePromoCode("  vesna10 ")).toBe("VESNA10");
    expect(normalizePromoCode("ab")).toBeNull();
    expect(normalizePromoCode("весна")).toBe("ВЕСНА");
    expect(normalizePromoCode("жаңа-жыл")).toBe("ЖАҢА-ЖЫЛ");
    expect(normalizePromoCode("😀😀😀")).toBeNull();
    expect(normalizePromoCode("two words")).toBeNull();
  });

  it("панель: неверный код или сумма — bad, повтор кода — taken, процент больше 100 — bad", async () => {
    const db = pgliteV4(pg, { botId: A });
    const base = {
      botId: A,
      kind: "percent" as const,
      currency: null,
      maxUses: null,
      oncePerBuyer: false,
      expiresAt: null,
      by: "seller",
    };
    expect(await createPromo(db, { ...base, code: "x", value: 10 })).toEqual({
      ok: false,
      reason: "bad",
    });
    expect(await createPromo(db, { ...base, code: "OVER", value: 150 })).toEqual({
      ok: false,
      reason: "bad",
    });
    // Фиксированная без валюты — в основной валюте магазина.
    expect(
      (await createPromo(db, { ...base, code: "FIXNOCUR", kind: "fixed", value: 100 })).ok,
    ).toBe(true);
    expect((await listPromos(db, A)).find((p) => p.code === "FIXNOCUR")?.currency).toBe("KZT");
    expect((await createPromo(db, { ...base, code: "dup1", value: 5 })).ok).toBe(true);
    expect(await createPromo(db, { ...base, code: "DUP1", value: 5 })).toEqual({
      ok: false,
      reason: "taken",
    });
  });
});

describe("применение к заказу", () => {
  it("процент от суммы с округлением; в истории событие promo с кодом и суммой", async () => {
    await promo("TEN", { value: 10 });
    const { db, orderId } = await order();
    expect((await orderPromo(db, A, orderId)).can).toBe(true);
    const r = await applyPromo(db, { botId: A, orderId, code: " ten ", by: "telegram" });
    // 12 345.00 × 10 % = 1 234.50 → 123 450 минорных.
    expect(r).toEqual({ ok: true, code: "TEN", discountMinor: 123_450, totalMinor: 1_111_050 });
    expect(await total(orderId)).toEqual({ total: "1111050", disc: "123450" });
    const ev = await pg.query<{ detail: { code: string; discount_minor: number } }>(
      "select detail from v4.order_events where order_id = $1 and kind = 'promo'",
      [orderId],
    );
    expect(ev.rows[0]?.detail).toMatchObject({ code: "TEN", discount_minor: 123_450 });
    const money = await pg.query<{ due: string }>(
      "select due_minor::text as due from v4.order_money where order_id = $1",
      [orderId],
    );
    expect(money.rows[0]?.due).toBe("1111050");
    // Второй код на тот же заказ — нет.
    expect(await applyPromo(db, { botId: A, orderId, code: "TEN", by: "telegram" })).toEqual({
      ok: false,
      reason: "already",
    });
    expect(await orderPromo(db, A, orderId)).toEqual({
      code: "TEN",
      discountMinor: 123_450,
      can: false,
    });
  });

  it("фиксированная — не больше суммы; другая валюта — currency", async () => {
    await promo("BIG", { kind: "fixed", value: 99_000_000, currency: "KZT" });
    await promo("RUB", { kind: "fixed", value: 10_000, currency: "RUB" });
    const { db, orderId } = await order();
    expect(await applyPromo(db, { botId: A, orderId, code: "RUB", by: "t" })).toEqual({
      ok: false,
      reason: "currency",
    });
    const r = await applyPromo(db, { botId: A, orderId, code: "BIG", by: "t" });
    expect(r).toMatchObject({ ok: true, discountMinor: 1_234_500, totalMinor: 0 });
  });

  it("нет кода, выключен, истёк — отказ; чужой магазин кода не видит", async () => {
    const off = await promo("OFFCODE");
    expect(
      await setPromoActive(pgliteV4(pg, { botId: A }), { botId: A, id: off, active: false }),
    ).toBe(true);
    await promo("OLD", { expiresAt: "2020-01-01T00:00:00Z" });
    const { db, orderId } = await order();
    for (const [code, reason] of [
      ["NOPE", "not_found"],
      ["OFFCODE", "not_found"],
      ["OLD", "expired"],
    ] as const) {
      expect(await applyPromo(db, { botId: A, orderId, code, by: "t" })).toEqual({
        ok: false,
        reason,
      });
    }
    const other = await order(B);
    expect(
      await applyPromo(other.db, { botId: B, orderId: other.orderId, code: "TEN", by: "t" }),
    ).toEqual({ ok: false, reason: "not_found" });
    // Чужой магазин не применит код к заказу A под своей ролью.
    await expect(applyPromo(other.db, { botId: A, orderId, code: "TEN", by: "t" })).rejects.toThrow(
      /foreign_bot/,
    );
    expect(await total(orderId)).toEqual({ total: "1234500", disc: "0" });
  });

  it("лимит использований: два заказа одновременно — один получает скидку; отмена возвращает код", async () => {
    await promo("ONE", { maxUses: 1 });
    const x = await order();
    const y = await order();
    const [rx, ry] = await Promise.all([
      applyPromo(x.db, { botId: A, orderId: x.orderId, code: "ONE", by: "t" }),
      applyPromo(y.db, { botId: A, orderId: y.orderId, code: "ONE", by: "t" }),
    ]);
    expect([rx.ok, ry.ok].filter(Boolean)).toHaveLength(1);
    const loser = rx.ok ? y : x;
    const winner = rx.ok ? x : y;
    expect(rx.ok ? ry : rx).toEqual({ ok: false, reason: "exhausted" });
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 'buyer', closed_at = now() where id = $1",
      [winner.orderId],
    );
    expect(
      await applyPromo(loser.db, { botId: A, orderId: loser.orderId, code: "ONE", by: "t" }),
    ).toMatchObject({
      ok: true,
    });
    const listed = (await listPromos(pgliteV4(pg, { botId: A }), A)).find((p) => p.code === "ONE");
    expect(listed).toMatchObject({ used: 1, maxUses: 1, active: true });
  });

  it("«один раз на покупателя»: второй заказ того же покупателя — used, другой покупатель — да", async () => {
    await promo("ONCE", { oncePerBuyer: true });
    const first = await order(A, "same-buyer");
    expect(
      (await applyPromo(first.db, { botId: A, orderId: first.orderId, code: "ONCE", by: "t" })).ok,
    ).toBe(true);
    const again = await order(A, "same-buyer");
    expect(
      await applyPromo(again.db, { botId: A, orderId: again.orderId, code: "ONCE", by: "t" }),
    ).toEqual({
      ok: false,
      reason: "used",
    });
    const other = await order(A, "other-buyer");
    expect(
      (await applyPromo(other.db, { botId: A, orderId: other.orderId, code: "ONCE", by: "t" })).ok,
    ).toBe(true);
  });

  it("после денег, выданной ссылки шлюза или чека на проверке — locked, сумма не меняется", async () => {
    const paid = await order();
    await pg.query(
      "select * from v4.record_payment($1, $2, 1000, 'KZT', 'manual', 'promo-pay-1', 'seller')",
      [A, paid.orderId],
    );
    const link = await order();
    await pg.query(
      "insert into v4.pay_links (bot_id, order_id, expires_at) values ($1, $2, now() + interval '1 day')",
      [A, link.orderId],
    );
    for (const o of [paid, link]) {
      expect((await orderPromo(o.db, A, o.orderId)).can).toBe(false);
      expect(
        await applyPromo(o.db, { botId: A, orderId: o.orderId, code: "TEN", by: "t" }),
      ).toEqual({
        ok: false,
        reason: "locked",
      });
      expect((await total(o.orderId)).disc).toBe("0");
    }
  });
});
