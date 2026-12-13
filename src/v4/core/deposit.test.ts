import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { createOrder, orderPayNow, recordPayment } from "./money/money";
import { orderCard } from "../channels/card";
import { notificationLine } from "../jobs/notify";
import { applyShopCarry } from "../transfer/shop-carry";
import { paymentModeOf } from "./deposit";

/**
 * Частичная оплата (135, перенос v3 payment_mode / deposit_percent): задаток
 * за физический товар, остаток до выдачи; «при получении» — сразу ничего,
 * заказ не истекает; цифровой товар всегда целиком. Деньги — только в книге.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a135";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
let n = 0;

async function product(physical: boolean, price = 1_000_000) {
  return (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, $2, 'file', $3, $4) returning id",
      [A, physical ? "Торт" : "Курс", price, physical],
    )
  ).rows[0]!.id;
}
async function order(productIds: string[]) {
  const buyer = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', $2) returning id",
      [A, `b${++n}`],
    )
  ).rows[0]!.id;
  const o = await createOrder(db(), {
    botId: A,
    buyerId: buyer,
    country: "KZ",
    productIds,
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  return o.value.id;
}
const pay = async (orderId: string, amountMinor: number, ref: string) => {
  const r = await recordPayment(db(), {
    botId: A,
    orderId,
    amountMinor,
    currency: "KZT",
    method: "transfer",
    externalRef: ref,
    by: "seller",
  });
  if (!r.ok) throw new Error(r.code);
};
const mode = (m: string, pct: number | null = null) =>
  db().call("set_payment_mode", { p_bot_id: A, p_mode: m, p_percent: pct });
const underpaid = async (orderId: string) =>
  (
    await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where order_id = $1 and kind = 'underpaid' and status = 'open'",
      [orderId],
    )
  ).rows[0]!.n;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg?.close());

describe("сколько просить сейчас", () => {
  it("по умолчанию всё сразу; задаток 50 % — половина, потом остаток; underpaid после задатка нет", async () => {
    const cake = await product(true);
    const full = await order([cake]);
    expect(await orderPayNow(db(), A, full)).toBe(1_000_000);

    await mode("deposit", 50);
    const o = await order([cake]);
    expect(await orderPayNow(db(), A, o)).toBe(500_000);
    await pay(o, 200_000, "d-1");
    expect(await orderPayNow(db(), A, o)).toBe(300_000); // задаток ещё не покрыт
    expect(await underpaid(o)).toBe(1); // меньше задатка — продавцу дело
    await pay(o, 300_000, "d-2");
    expect(await orderPayNow(db(), A, o)).toBe(500_000); // задаток внесён — остаток
    const st = await pg.query<{ s: string }>(
      "select money_state s from v4.order_money where order_id = $1",
      [o],
    );
    expect(st.rows[0]!.s).toBe("partial");
    await pay(o, 500_000, "d-3");
    expect(await orderPayNow(db(), A, o)).toBe(0);
  });

  it("задаток внесён сразу — дела underpaid нет", async () => {
    await mode("deposit", 30);
    const o = await order([await product(true, 100_000)]);
    expect(await orderPayNow(db(), A, o)).toBe(30_000);
    await pay(o, 30_000, "d-4");
    expect(await underpaid(o)).toBe(0);
  });

  it("цифровой товар — всегда целиком, даже при задатке", async () => {
    await mode("deposit", 50);
    const o = await order([await product(false, 400_000)]);
    expect(await orderPayNow(db(), A, o)).toBe(400_000);
  });

  it("при получении: сейчас 0, заказ не истекает за 7 дней, а заказ «всё сразу» истекает", async () => {
    await mode("on_receipt");
    const o = await order([await product(true, 300_000)]);
    expect(await orderPayNow(db(), A, o)).toBe(0);
    const digital = await order([await product(false, 300_000)]);
    await pg.query(
      "update v4.orders set expires_at = now() - interval '1 day' where id in ($1, $2)",
      [o, digital],
    );
    await db().call("expire_orders", { p_bot_id: A });
    const r = await pg.query<{ id: string; status: string }>(
      "select id, status from v4.orders where id in ($1, $2)",
      [o, digital],
    );
    const by = Object.fromEntries(r.rows.map((x) => [x.id, x.status]));
    expect(by[o]).toBe("open");
    expect(by[digital]).toBe("expired");
  });

  it("правило фиксируется на заказе (146): переключение настройки не меняет открытые заказы", async () => {
    await mode("on_receipt");
    const atReceipt = await order([await product(true, 300_000)]);
    await mode("deposit", 50);
    const deposit = await order([await product(true, 200_000)]);
    await pay(deposit, 100_000, "d-146");
    await mode("full");
    // Покупателю сказали «при получении» — заказ не истекает и не просит денег сейчас.
    expect(await orderPayNow(db(), A, atReceipt)).toBe(0);
    await pg.query("update v4.orders set expires_at = now() - interval '1 day' where id = $1", [
      atReceipt,
    ]);
    await db().call("expire_orders", { p_bot_id: A });
    const st = await pg.query<{ status: string }>("select status from v4.orders where id = $1", [
      atReceipt,
    ]);
    expect(st.rows[0]!.status).toBe("open");
    // Задаток внесён до переключения — дела «недоплата» нет, просим остаток.
    expect(await underpaid(deposit)).toBe(0);
    expect(await orderPayNow(db(), A, deposit)).toBe(100_000);
    // Новый заказ — уже по новому правилу.
    const fresh = await order([await product(true, 300_000)]);
    expect(await orderPayNow(db(), A, fresh)).toBe(300_000);
  });

  it("неверное правило — отказ, магазин не меняется", async () => {
    await expect(mode("half")).rejects.toThrow(/bad_status/);
    await expect(mode("deposit", 0)).rejects.toThrow(/amount_not_positive/);
  });
});

describe("покупатель видит", () => {
  it("карточка: задаток сейчас с кнопкой оплаты; при получении — без кнопки", () => {
    const base = {
      no: 7,
      orderId: "o1",
      state: "unpaid" as const,
      paidMinor: 0,
      dueMinor: 1_000_000,
      currency: "KZT",
      pay: { kind: "robokassa", link: "https://pay/x", details: null, receipt: null },
    };
    const dep = orderCard({ ...base, payNowMinor: 500_000, lang: "ru" });
    expect(dep.text).toContain("Сейчас — задаток: ");
    expect(dep.buttons.some((b) => b.url === "https://pay/x")).toBe(true);
    for (const lang of ["kk", "en", "uz"])
      expect(orderCard({ ...base, payNowMinor: 500_000, lang }).text).not.toContain("задаток");
    const onRec = orderCard({ ...base, payNowMinor: 0, lang: "ru" });
    expect(onRec.text).toContain("Оплата при получении");
    expect(onRec.buttons.some((b) => b.url)).toBe(false);
    expect(orderCard({ ...base, lang: "ru" }).text).not.toContain("задаток");
  });

  it("шаг «Готов» с долгом — остаток в уведомлении, ключ уведомления прежний", async () => {
    await mode("deposit", 50);
    const o = await order([await product(true, 200_000)]);
    await pay(o, 100_000, "d-5");
    for (const step of ["accepted", "working", "ready"])
      await db().call("advance_fulfillment", {
        p_bot_id: A,
        p_order_id: o,
        p_step: step,
        p_created_by: "seller",
      });
    const r = await pg.query<{ params: Record<string, unknown>; dedupe_key: string }>(
      "select params, dedupe_key from v4.notifications where order_id = $1 and kind = 'fulfill_step' order by id",
      [o],
    );
    expect(r.rows.map((x) => x.params.due_minor ?? null)).toEqual([null, null, 100_000]);
    expect(r.rows[2]!.dedupe_key).toBe(`fulfill_step:${o}:ready`);
    const line = notificationLine(
      {
        id: 1,
        botId: A,
        audience: "buyer",
        urgency: "now",
        kind: "fulfill_step",
        orderId: o,
        caseId: null,
        params: r.rows[2]!.params,
      } as never,
      "ru",
    );
    expect(line).toContain("Осталось оплатить: 1000.00 KZT");
  });
});

describe("перенос правила из v3", () => {
  it("значения v3 разбираются как в v3: мусор — всё сразу, процент вне 1–100 — 30", () => {
    expect(paymentModeOf("deposit", "50")).toEqual({ mode: "deposit", percent: 50 });
    expect(paymentModeOf("deposit", "0")).toEqual({ mode: "deposit", percent: 30 });
    expect(paymentModeOf("half", null)).toEqual({ mode: "full", percent: 30 });
    expect(paymentModeOf("on_receipt", "abc")).toEqual({ mode: "on_receipt", percent: 30 });
  });

  it("переезд записывает правило магазину v4", async () => {
    await mode("full");
    const r = await applyShopCarry(
      db(),
      A,
      {
        openOrders: [],
        stock: [],
        discounts: [],
        promos: [],
        students: [],
        courses: [],
        vip: [],
        broadcasts: [],
        cabinetFiles: [],
        deliveryZones: [],
        paymentMode: { mode: "deposit", percent: 40 },
      },
      new Date(),
    );
    expect(r.checks.filter((c) => c.area === "payment_mode")).toEqual([]);
    const s = await pg.query<{ m: string; p: number }>(
      "select payment_mode m, deposit_percent p from v4.shops where bot_id = $1",
      [A],
    );
    expect(s.rows[0]).toEqual({ m: "deposit", p: 40 });
  });
});
