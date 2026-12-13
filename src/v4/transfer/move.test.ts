import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { fakeDb, type FakeDb } from "../../../tests/fake-db";
import { pgliteV4, v4Db } from "../test/pg";
import { PUBLIC_V3 } from "../test/public-v3";
import { leftInV4, MOVE_SWITCH_ON, prepareMove, switchMove } from "./move.server";

/**
 * Переезд одной операцией (разбор 1.9, 1.10, 1.2, 36.19) на настоящем Postgres:
 * копия (107), ИИ-продавец (022), вторая опись, предполёт — один отчёт. Флаг пишет
 * только `switchMove`, и только когда переключение включено.
 */

const BOT = "6a7e0000-0000-4000-8000-000000000001";
const P1 = "6a7e0000-0000-4000-8000-0000000000a1";
const P2 = "6a7e0000-0000-4000-8000-0000000000a2";
let pg: PGlite;
let v3: FakeDb;

const ctxOf = (servedBy?: string, since?: string) =>
  ({
    db: v3,
    tenant: { id: BOT, name: "Лавка", settings: { served_by: servedBy, served_by_since: since } },
  }) as unknown as TenantContext;

beforeAll(async () => {
  pg = await v4Db();
  await pg.exec(PUBLIC_V3);
  await pg.query("insert into public.bots values ($1, '{}', '{}')", [BOT]);
  await pg.query(
    `insert into public.bot_users (bot_id, user_key, platform, telegram_id, first_name, language_code, loyalty_points)
     values ($1, 'tg_555', 'telegram', 555, 'Мария', 'ru', 40)`,
    [BOT],
  );
  await pg.query(
    `insert into public.products (id, bot_id, name, price, currency, is_active, description, fulfillment_kind, stock_quantity) values
      ($1, $3, 'Тетрадь', 1500, 'KZT', true, 'Для 5 класса', 'digital', null),
      ($2, $3, 'Свеча', 4000, 'KZT', true, 'Воск', 'physical', 7)`,
    [P1, P2, BOT],
  );
  await pg.query(
    "insert into public.payment_methods (bot_id, country_code, currency, instructions, is_active) values ($1, 'KZ', 'KZT', 'Kaspi', true)",
    [BOT],
  );
  // Категории v3 (153): дерево и связь «Свеча» → «Свечи».
  await pg.query(
    `insert into public.categories (id, bot_id, name, parent_id, sort_order, is_visible) values
      ('6a7e0000-0000-4000-8000-0000000000c1', $1, 'Декор', null, 0, true),
      ('6a7e0000-0000-4000-8000-0000000000c2', $1, 'Свечи', '6a7e0000-0000-4000-8000-0000000000c1', 1, true)`,
    [BOT],
  );
  await pg.query(
    "update public.products set category_ids = array['6a7e0000-0000-4000-8000-0000000000c2'::uuid, '6a7e0000-0000-4000-8000-0000000000ff'::uuid] where id = $1",
    [P2],
  );
  await pg.query(
    "insert into public.orders values (7, $1, 'tg_555', 'awaiting_payment', 'KZ', 40, 40, now())",
    [BOT],
  );

  v3 = fakeDb({ maxRows: 1000 });
  v3.tables.app_settings = [{ bot_id: BOT, key: "shop_name", value: "Лавка" }];
  v3.tables.bot_users = [{ bot_id: BOT, user_key: "tg_555", telegram_id: 555, state: {} }];
  v3.tables.blocked_users = [];
  v3.tables.products = [
    { bot_id: BOT, id: P1, description: "Для 5 класса", keywords: [], stock_quantity: null },
    { bot_id: BOT, id: P2, description: "Воск", keywords: [], stock_quantity: 7 },
  ];
  v3.tables.product_images = [];
  v3.tables.promo_codes = [
    {
      bot_id: BOT,
      id: "c1",
      code: "osen10",
      discount_type: "percent",
      discount_value: 10,
      max_uses: null,
      used_count: 0,
      valid_until: null,
      is_active: true,
      created_at: "2026-11-01T00:00:00Z",
    },
  ];
  v3.tables.orders = [{ bot_id: BOT, id: 7, status: "awaiting_payment" }];
  v3.tables.vip_subscriptions = [];
  v3.tables.broadcasts = [{ bot_id: BOT, id: "b1", status: "pending" }];
}, 60_000);
afterAll(async () => pg?.close());

describe("переезд одной операцией", () => {
  it("переключение из пульта выключено до отдельного «да»", () => {
    expect(MOVE_SWITCH_ON).toBe(false);
  });

  it("магазин не на v3 — отказ, ничего не копируется", async () => {
    const v4 = pgliteV4(pg);
    expect(await prepareMove({ ctx: ctxOf("v1"), v4, by: "op" })).toEqual({
      ok: false,
      reason: "not_v2",
    });
    expect(await prepareMove({ ctx: ctxOf("v4"), v4, by: "op" })).toEqual({
      ok: false,
      reason: "already_v4",
    });
    const shops = await pg.query("select 1 from v4.shops where bot_id = $1", [BOT]);
    expect(shops.rows).toEqual([]);
  });

  it("подготовка: копия, продавец, опись и предполёт в одном отчёте; открытый заказ v3 держит флаг", async () => {
    const r = await prepareMove({ ctx: ctxOf("v2"), v4: pgliteV4(pg), by: "op" });
    if (!r.ok) throw new Error(r.reason);
    expect(r.report.copied.products).toBe(2);
    expect(r.report.copied.buyers).toBe(1);
    expect(r.report.currency).toBe("KZT");
    expect(r.report.carried).toBeGreaterThan(0);
    expect(r.report.ready).toBe(false);
    expect(r.report.blockers).toEqual([
      "в v3 1 открытых заказов (ждут оплаты или ещё не выданы): довести их в v3 до переключения",
    ]);
    const areas = r.report.check.map((c) => c.area);
    // Категории перенесены (153): дерево и связь товара; чужой id отброшен.
    expect(r.report.check.some((c) => c.item.startsWith("categories"))).toBe(false);
    const cats = await pg.query(
      "select name, parent_id from v4.categories where bot_id = $1 order by sort_order",
      [BOT],
    );
    expect(cats.rows).toEqual([
      { name: "Декор", parent_id: null },
      { name: "Свечи", parent_id: "6a7e0000-0000-4000-8000-0000000000c1" },
    ]);
    const link = await pg.query("select category_ids from v4.products where id = $1", [P2]);
    expect(link.rows[0]).toEqual({ category_ids: ["6a7e0000-0000-4000-8000-0000000000c2"] });
    expect(areas).toContain("orders");
    expect(areas).toContain("broadcasts");
    expect(areas).toContain("уроки");
    // Промокод перенесён в v4 тем же кодом.
    const promo = await pg.query<{ code: string }>(
      "select code from v4.promo_codes where bot_id = $1",
      [BOT],
    );
    expect(promo.rows.map((p) => p.code)).toEqual(["OSEN10"]);
    // Склад свечи — 7, один раз.
    const stock = await pg.query<{ n: number }>("select v4.stock_on_hand($1, $2) n", [BOT, P2]);
    expect(Number(stock.rows[0]!.n)).toBe(7);
  });

  it("заказ v3 в работе (готов, ещё не выдан) тоже держит флаг: v4 о нём не узнает (вопрос 8)", async () => {
    v3.tables.orders = [{ bot_id: BOT, id: 9, status: "ready" }];
    const r = await prepareMove({ ctx: ctxOf("v2"), v4: pgliteV4(pg), by: "op" });
    if (!r.ok) throw new Error(r.reason);
    expect(r.report.ready).toBe(false);
    expect(r.report.blockers[0]).toContain("в v3 1 открытых заказов");
  });

  it("повтор ничего не задваивает; без открытых заказов v3 магазин готов", async () => {
    v3.tables.orders = [{ bot_id: BOT, id: 7, status: "delivered" }];
    const r = await prepareMove({ ctx: ctxOf("v2"), v4: pgliteV4(pg), by: "op" });
    if (!r.ok) throw new Error(r.reason);
    expect(r.report.copied.products).toBe(0);
    expect(r.report.copied.buyers).toBe(0);
    expect(r.report.blockers).toEqual([]);
    expect(r.report.ready).toBe(true);
    const n = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.products where bot_id = $1",
      [BOT],
    );
    expect(n.rows[0]!.n).toBe(2);
    const stock = await pg.query<{ n: number }>("select v4.stock_on_hand($1, $2) n", [BOT, P2]);
    expect(Number(stock.rows[0]!.n)).toBe(7);
  });

  it("переключение выключено — флаг не пишется", async () => {
    const writes: unknown[] = [];
    const r = await switchMove({
      ctx: ctxOf("v2"),
      v4: pgliteV4(pg),
      by: "op",
      action: "switch",
      on: MOVE_SWITCH_ON,
      write: async (p) => void writes.push(p),
    });
    expect(r).toEqual({ ok: false, reason: "switch_off" });
    expect(writes).toEqual([]);
  });

  it("включённое переключение: не готов — не пишет; готов — флаг v4 с датой", async () => {
    const writes: Array<{ served_by: string; served_by_since: string }> = [];
    const write = async (p: { served_by: "v4" | "v2"; served_by_since: string }) =>
      void writes.push(p);
    v3.tables.orders = [{ bot_id: BOT, id: 8, status: "paid" }];
    const blocked = await switchMove({
      ctx: ctxOf("v2"),
      v4: pgliteV4(pg),
      by: "op",
      action: "switch",
      on: true,
      write,
    });
    expect(blocked).toMatchObject({ ok: false, reason: "not_ready" });
    expect(writes).toEqual([]);

    v3.tables.orders = [];
    const now = new Date("2026-12-11T10:00:00Z");
    const done = await switchMove({
      ctx: ctxOf("v2"),
      v4: pgliteV4(pg),
      by: "op",
      action: "switch",
      on: true,
      now,
      write,
    });
    expect(done).toEqual({ ok: true, servedBy: "v4" });
    expect(writes).toEqual([{ served_by: "v4", served_by_since: now.toISOString() }]);
  });

  it("откат: открытый заказ v4 держит флаг; без него — v2 и опись того, что осталось в v4", async () => {
    const since = "2026-12-01T00:00:00Z";
    const buyer = await pg.query<{ id: string }>("select id from v4.buyers where bot_id = $1", [
      BOT,
    ]);
    const buyerId = buyer.rows[0]!.id;
    await pg.query(
      `insert into v4.orders (bot_id, no, buyer_id, currency, subtotal_minor, total_minor, created_by)
       values ($1, 41, $2, 'KZT', 150000, 150000, 'test')`,
      [BOT, buyerId],
    );
    const writes: unknown[] = [];
    const write = async (p: unknown) => void writes.push(p);
    const held = await switchMove({
      ctx: ctxOf("v4", since),
      v4: pgliteV4(pg),
      by: "op",
      action: "rollback",
      on: true,
      write,
    });
    expect(held).toMatchObject({
      ok: false,
      reason: "open_orders_v4",
      left: { openOrders: 1, openOrderNos: [41], ordersSince: 1 },
    });
    expect(writes).toEqual([]);

    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 'test', closed_at = now() where bot_id = $1 and no = 41",
      [BOT],
    );
    const back = await switchMove({
      ctx: ctxOf("v4", since),
      v4: pgliteV4(pg),
      by: "op",
      action: "rollback",
      on: true,
      write,
    });
    expect(back).toMatchObject({ ok: true, servedBy: "v2", left: { openOrders: 0 } });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ served_by: "v2" });
  });

  it("опись v4 после переключения считает оплаты по валютам и баллы без перенесённых", async () => {
    const left = await leftInV4(pgliteV4(pg), BOT, "2026-12-01T00:00:00Z");
    expect(left.moneySince).toEqual({});
    // Перенесённые 40 баллов — запись migrated, в опись «после переключения» не входят.
    expect(left.pointsSince).toBe(0);
  });
});
