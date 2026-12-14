import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { pgliteV4, v4Db } from "../test/pg";
import { PUBLIC_V3 } from "../test/public-v3";
import { carryBackToV3, leftInV4, switchMove } from "./move.server";

/**
 * Откат магазина с v4 на v3 (дыра 19, миграция 159) на настоящем Postgres: то, что
 * v4 приняла после переключения, оказывается в v3 — покупатели, исполненные заказы
 * с позициями и оплатами в истории, баллы, продления клуба. Повтор ничего не задваивает.
 */

const BOT = "6b7e0000-0000-4000-8000-000000000001";
const P1 = "6b7e0000-0000-4000-8000-0000000000a1";
const P2 = "6b7e0000-0000-4000-8000-0000000000a2";
const T1 = "6b7e0000-0000-4000-8000-0000000000b1";
const S1 = "6b7e0000-0000-4000-8000-0000000000c1";
const NEW_BUYER = "6b7e0000-0000-4000-8000-0000000000d1";
let pg: PGlite;
let since: string;
let maria: string;

const ctxOf = (servedBy: string) =>
  ({
    db: null,
    tenant: { id: BOT, name: "Лавка", settings: { served_by: servedBy, served_by_since: since } },
  }) as unknown as TenantContext;

async function order(
  buyer: string,
  products: string[],
  test = false,
): Promise<{ id: string; no: number }> {
  const r = await pg.query<{ id: string; no: number }>(
    "select id, no from v4.create_order($1, $2, 'KZ', $3::uuid[], 0, $4)",
    [BOT, buyer, products, test],
  );
  return { id: r.rows[0]!.id, no: Number(r.rows[0]!.no) };
}

async function pay(o: { id: string }, minor: number, method: string, ref: string) {
  await pg.query("select * from v4.record_payment($1, $2, $3, 'KZT', $4, $5, 'test')", [
    BOT,
    o.id,
    minor,
    method,
    ref,
  ]);
  await pg.query("select v4.grant_access_for_order($1, $2, 'test')", [BOT, o.id]);
}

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
    `insert into public.products (id, bot_id, name, price, currency, is_active, fulfillment_kind, stock_quantity) values
      ($1, $3, 'Тетрадь', 1500, 'KZT', true, 'digital', null),
      ($2, $3, 'Свеча', 4000, 'KZT', true, 'physical', 7)`,
    [P1, P2, BOT],
  );
  await pg.query(
    "insert into public.vip_tariffs values ($1, $2, 'Клуб', 5000, 'KZT', 30, null, true)",
    [T1, BOT],
  );
  await pg.query(
    `insert into public.vip_subscriptions (id, bot_id, telegram_id, first_name, tariff_id, status, started_at, expires_at)
     values ($1, $2, 777, 'Олжас', $3, 'active', now() - interval '25 days', now() + interval '5 days')`,
    [S1, BOT, T1],
  );
  await pg.query(
    "insert into public.orders (id, bot_id, user_key, status, order_no, total, paid_amount) values (7, $1, 'tg_555', 'delivered', 40, 1500, 1500)",
    [BOT],
  );
  await pg.query("select v4.copy_from_public($1)", [BOT]);
  const b = await pg.query<{ id: string }>("select (md5('v4buyer:' || $1 || ':tg_555'))::uuid id", [
    BOT,
  ]);
  maria = b.rows[0]!.id;
  // Момент переключения на v4: всё ниже — работа v4.
  const t = await pg.query<{ t: Date }>("select clock_timestamp() t");
  since = t.rows[0]!.t.toISOString();

  // Новый покупатель в v4 (Telegram 888).
  await pg.query(
    "insert into v4.buyers (id, bot_id, name, language) values ($1, $2, 'Айдана', 'kk')",
    [NEW_BUYER, BOT],
  );
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', '888', $2)",
    [BOT, NEW_BUYER],
  );
});

afterAll(async () => {
  await pg.close();
});

describe("откат с v4 переносит в v3 то, что v4 приняла после переключения", () => {
  let a: { id: string; no: number };
  let b: { id: string; no: number };

  it("открытый заказ v4 держит откат: ничего не перенесено, флаг не тронут", async () => {
    a = await order(maria, [P1]);
    const writes: unknown[] = [];
    const held = await switchMove({
      ctx: ctxOf("v4"),
      v4: pgliteV4(pg),
      by: "op",
      action: "rollback",
      on: true,
      write: async (p) => void writes.push(p),
    });
    expect(held).toMatchObject({ ok: false, reason: "open_orders_v4" });
    expect(writes).toEqual([]);
    const n = await pg.query<{ n: number }>(
      "select count(*)::int n from public.orders where bot_id = $1",
      [BOT],
    );
    expect(n.rows[0]!.n).toBe(1);
    // Функция сама тоже отказывает при открытом заказе.
    await expect(carryBackToV3(pgliteV4(pg), BOT, since)).rejects.toThrow(/open_orders/);
  });

  it("после оплат — два заказа, баллы и клуб в v3; номер, занятый в v3, даёт v3", async () => {
    // Заказ A: Мария, цифровой, онлайн-оплата; списала 10 баллов и получила 15.
    await pay(a, 150000, "prodamus", "inv-1");
    await pg.query(
      "insert into v4.points (bot_id, buyer_id, order_id, kind, delta, created_by) values ($1, $2, $3, 'redeem', -10, 'test')",
      [BOT, maria, a.id],
    );
    await pg.query("select v4.earn_order_points($1, $2, 15, 'test')", [BOT, a.id]);
    // Заказ B: новая покупательница, физический товар, перевод по чеку, ещё не выдан.
    b = await order(NEW_BUYER, [P2]);
    await pay(b, 400000, "transfer", "chk-2");
    // Тестовый заказ не переносится.
    const t = await order(maria, [P1], true);
    await pay(t, 150000, "prodamus", "inv-test");
    // Клуб: перенесённая подписка продлена в v4 на 30 дней.
    await pg.query(
      "update v4.access set ends_at = ends_at + interval '30 days' where id = (md5('v4access:vip:' || $1))::uuid",
      [S1],
    );
    // Номер заказа B уже занят в v3 (например, заказ вручную после отката флага).
    await pg.query(
      "insert into public.orders (id, bot_id, user_key, status, order_no) values (8, $1, 'tg_555', 'cancelled', $2)",
      [BOT, b.no],
    );

    const writes: Array<{ served_by: string }> = [];
    const back = await switchMove({
      ctx: ctxOf("v4"),
      v4: pgliteV4(pg),
      by: "op",
      action: "rollback",
      on: true,
      write: async (p) => void writes.push(p),
    });
    expect(back).toMatchObject({
      ok: true,
      servedBy: "v2",
      back: {
        carried: { orders: 2, items: 2, points_buyers: 1, points_total: 5, club_extended: 1 },
        check: { orders_without_key: 0, physical_open: 1, overpaid: 0 },
      },
    });
    expect(writes).toEqual([expect.objectContaining({ served_by: "v2" })]);

    const users = await pg.query<{
      user_key: string;
      loyalty_points: number;
      first_name: string | null;
    }>(
      "select user_key, loyalty_points, first_name from public.bot_users where bot_id = $1 order by user_key",
      [BOT],
    );
    expect(users.rows).toEqual([
      { user_key: "tg_555", loyalty_points: 45, first_name: "Мария" },
      { user_key: "tg_888", loyalty_points: 0, first_name: "Айдана" },
    ]);

    const orders = await pg.query<Record<string, unknown>>(
      `select id, user_key, platform, telegram_id::int tg, status, order_no::int no, total::int total,
              paid_amount::int paid, currency, points_earned, fulfillment_kind, admin_note
       from public.orders where bot_id = $1 and admin_note like 'Заказ v4%' order by admin_note`,
      [BOT],
    );
    expect(orders.rows).toHaveLength(2);
    const [oa, ob] = orders.rows as Array<Record<string, unknown>>;
    expect(oa).toMatchObject({
      user_key: "tg_555",
      platform: "telegram",
      tg: 555,
      status: "delivered",
      no: a.no,
      total: 1500,
      paid: 1500,
      currency: "KZT",
      points_earned: 15,
      fulfillment_kind: "digital",
      admin_note: `Заказ v4 №${a.no}`,
    });
    expect(ob).toMatchObject({
      user_key: "tg_888",
      status: "accepted",
      total: 4000,
      paid: 4000,
      fulfillment_kind: "physical",
      admin_note: `Заказ v4 №${b.no}`,
    });
    expect(ob!.no).not.toBe(b.no);
    expect(Number(ob!.no)).toBeGreaterThan(b.no);

    const items = await pg.query<{ product_id: string; name_snapshot: string; price: number }>(
      `select i.product_id, i.name_snapshot, i.price_snapshot::int price from public.order_items i
       where i.order_id in ($1, $2) order by i.price_snapshot`,
      [oa!.id, ob!.id],
    );
    expect(items.rows).toEqual([
      { product_id: P1, name_snapshot: "Тетрадь", price: 1500 },
      { product_id: P2, name_snapshot: "Свеча", price: 4000 },
    ]);

    // Деньги видны в истории заказа v3: сумма, способ и номер платежа.
    const ev = await pg.query<{ event_type: string; payload: Record<string, unknown> }>(
      "select event_type, payload from public.zernio_logs where bot_id = $1 and payload->>'order_id' = $2 order by id",
      [BOT, String(oa!.id)],
    );
    expect(ev.rows.map((r) => r.event_type)).toEqual(["order.placed", "order.payment"]);
    expect(ev.rows[1]!.payload).toMatchObject({
      amount: 1500,
      currency: "KZT",
      provider: "prodamus",
      invId: "inv-1",
      source: "online",
    });

    const counter = await pg.query<{ last_no: number }>(
      "select last_no::int last_no from public.order_counters where bot_id = $1",
      [BOT],
    );
    expect(counter.rows[0]!.last_no).toBeGreaterThanOrEqual(Math.max(Number(ob!.no), a.no));

    const vip = await pg.query<{ days: number }>(
      "select round(extract(epoch from expires_at - now()) / 86400)::int days from public.vip_subscriptions where id = $1",
      [S1],
    );
    expect(vip.rows[0]!.days).toBe(35);
  });

  it("заказ «Все языки» приходит в v3 с отметкой 'all'; повтор — ничего (173)", async () => {
    await pg.query("update v4.orders set all_langs = true where id = $1", [a.id]);
    const first = await carryBackToV3(pgliteV4(pg), BOT, since);
    expect(first.carried.all_langs_orders).toBe(1);
    const choice = await pg.query<{ c: string | null }>(
      "select delivery_lang_choice c from public.orders where bot_id = $1 and admin_note = $2",
      [BOT, `Заказ v4 №${a.no}`],
    );
    expect(choice.rows).toEqual([{ c: "all" }]);
    expect(
      (await carryBackToV3(pgliteV4(pg), BOT, since)).carried.all_langs_orders,
    ).toBeUndefined();
    await pg.query("update v4.orders set all_langs = false where id = $1", [a.id]);
  });

  it("повтор ничего не задваивает: ни заказов, ни баллов", async () => {
    const again = await carryBackToV3(pgliteV4(pg), BOT, since);
    expect(again.carried).toMatchObject({ orders: 0, items: 0, points_buyers: 0, buyers: 0 });
    const n = await pg.query<{ n: number }>(
      "select count(*)::int n from public.orders where bot_id = $1 and admin_note like 'Заказ v4%'",
      [BOT],
    );
    expect(n.rows[0]!.n).toBe(2);
    const pts = await pg.query<{ p: number }>(
      "select loyalty_points p from public.bot_users where bot_id = $1 and user_key = 'tg_555'",
      [BOT],
    );
    expect(pts.rows[0]!.p).toBe(45);
    const left = await leftInV4(pgliteV4(pg), BOT, since);
    expect(left.openOrders).toBe(0);
  });

  it("после отката баллы, набранные в v3, при новой подготовке переезда выравниваются", async () => {
    await pg.query(
      "update public.bot_users set loyalty_points = loyalty_points + 5 where bot_id = $1 and user_key = 'tg_555'",
      [BOT],
    );
    const n = await pg.query<{ n: number }>("select v4.points_sync_from_public($1) n", [BOT]);
    expect(n.rows[0]!.n).toBe(1);
    const bal = await pg.query<{ b: number }>("select v4.points_balance($1, $2) b", [BOT, maria]);
    expect(Number(bal.rows[0]!.b)).toBe(50);
    const again = await pg.query<{ n: number }>("select v4.points_sync_from_public($1) n", [BOT]);
    expect(again.rows[0]!.n).toBe(0);
  });
});
