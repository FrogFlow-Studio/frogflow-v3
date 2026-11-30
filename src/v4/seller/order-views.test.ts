import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { QueuedNotification } from "../core/cases/cases";
import { closeOrder, recordPayment } from "../core/money/money";
import { ordersPage, placeOrder, saveProduct, touchBuyer } from "../core/platform";
import { notificationLine } from "../jobs/notify";
import { pgliteV4, v4Db } from "../test/pg";
import { deleteOrderView, listOrderViews, remindUnpaid, saveOrderView } from "./order-views";

/**
 * Заказы (060): «старше N часов» в orders_page; сохранённые виды (замена по имени,
 * предел 20, чужой магазин не видит); «напомнить об оплате» — каждому открытому
 * неоплаченному заказу старше N часов одно напоминание, два нажатия сразу — одно,
 * оплаченные, отменённые и свежие не трогаются.
 */
const A = "a6a6a6a6-0000-4000-8000-000000006001";
const B = "b6b6b6b6-0000-4000-8000-000000006002";
let pg: PGlite;
const orders: { id: string; no: number }[] = [];

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const db = pgliteV4(pg, { botId: A });
  const product = await saveProduct(db, {
    botId: A,
    title: "Курс",
    kind: "file",
    priceMinor: 5000,
  });
  if (!product.ok) throw new Error(product.code);
  for (let i = 0; i < 5; i++) {
    const buyerId = await touchBuyer(db, {
      botId: A,
      channel: "telegram",
      externalId: `views-${i}`,
      country: "KZ",
      name: `Покупатель ${i}`,
    });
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
  // №0–3 созданы 5 часов назад, №4 — только что. №2 оплачен, №3 отменён.
  await pg.query(
    "update v4.orders set created_at = now() - interval '5 hours' where id = any($1::uuid[])",
    [orders.slice(0, 4).map((o) => o.id)],
  );
  const paid = await recordPayment(db, {
    botId: A,
    orderId: orders[2]!.id,
    amountMinor: 5000,
    currency: "KZT",
    method: "transfer",
    externalRef: "views-pay",
    by: "seller",
  });
  if (!paid.ok) throw new Error(paid.code);
  const c = await closeOrder(db, {
    botId: A,
    orderId: orders[3]!.id,
    status: "cancelled",
    reason: "передумал",
    by: "buyer",
  });
  if (!c.ok) throw new Error(c.code);
}, 120_000);
afterAll(async () => pg?.close());

describe("заказы v4: виды и напоминание об оплате", () => {
  it("«старше N часов»: ждут оплаты > 2 ч — два заказа, свежий не входит", async () => {
    const db = pgliteV4(pg, { botId: A });
    const page = await ordersPage(db, A, { filter: "unpaid", olderHours: 2 });
    expect(page.total).toBe(2);
    expect(page.rows.map((r) => r.no).sort()).toEqual([orders[0]!.no, orders[1]!.no].sort());
    expect((await ordersPage(db, A, { filter: "unpaid" })).total).toBe(3);
  });

  it("вид: сохранить, то же имя — замена, чужой магазин не видит и не удаляет", async () => {
    const db = pgliteV4(pg, { botId: A });
    const one = await saveOrderView(db, {
      botId: A,
      name: "Не оплатили > 2 ч",
      filter: "unpaid",
      olderHours: 2,
      by: "seller",
    });
    expect(one.ok).toBe(true);
    const again = await saveOrderView(db, {
      botId: A,
      name: " Не оплатили > 2 ч ",
      filter: "unpaid",
      olderHours: 3,
      by: "seller",
    });
    expect(again).toEqual(one);
    expect(await listOrderViews(db, A)).toEqual([
      {
        id: (one as { id: string }).id,
        name: "Не оплатили > 2 ч",
        filter: "unpaid",
        olderHours: 3,
      },
    ]);
    const dbB = pgliteV4(pg, { botId: B });
    expect(await listOrderViews(dbB, A)).toEqual([]);
    expect(await deleteOrderView(dbB, A, (one as { id: string }).id)).toBe(false);
    expect(
      await saveOrderView(db, { botId: A, name: "x", filter: "all", olderHours: 0, by: "s" }),
    ).toEqual({ ok: false, code: "bad_input" });
  });

  it("предел 20 видов, удаление освобождает место", async () => {
    const db = pgliteV4(pg, { botId: A });
    for (let i = 2; i <= 20; i++) {
      const r = await saveOrderView(db, {
        botId: A,
        name: `Вид ${i}`,
        filter: "all",
        olderHours: null,
        by: "s",
      });
      expect(r.ok).toBe(true);
    }
    const full = await saveOrderView(db, {
      botId: A,
      name: "Лишний",
      filter: "all",
      olderHours: null,
      by: "s",
    });
    expect(full).toEqual({ ok: false, code: "full" });
    const views = await listOrderViews(db, A);
    expect(views).toHaveLength(20);
    expect(await deleteOrderView(db, A, views[1]!.id)).toBe(true);
    expect(
      (
        await saveOrderView(db, {
          botId: A,
          name: "Лишний",
          filter: "all",
          olderHours: null,
          by: "s",
        })
      ).ok,
    ).toBe(true);
  });

  it("напомнить: два нажатия сразу — одно напоминание на заказ; оплаченный, отменённый и свежий — нет", async () => {
    const db = pgliteV4(pg, { botId: A });
    const [x, y] = await Promise.all([
      remindUnpaid(db, { botId: A, olderHours: 2, by: "seller" }),
      remindUnpaid(db, { botId: A, olderHours: 2, by: "manager" }),
    ]);
    if (!x.ok || !y.ok) throw new Error("remind");
    expect(x.data.queued + y.data.queued).toBe(2);
    expect(x.data.queued + x.data.already).toBe(2);
    const q = await pg.query<{ order_id: string; params: Record<string, unknown> }>(
      "select order_id, params from v4.notifications where bot_id = $1 and kind = 'pay_remind' order by order_id",
      [A],
    );
    expect(q.rows.map((r) => r.order_id).sort()).toEqual([orders[0]!.id, orders[1]!.id].sort());
    expect(q.rows[0]!.params).toMatchObject({ due_minor: 5000, currency: "KZT" });
    // Повтор позже и с меньшим сроком: два старых уже напомнены, свежий ещё моложе часа.
    const later = await remindUnpaid(db, { botId: A, olderHours: 1, by: "seller" });
    expect(later).toEqual({ ok: true, data: { queued: 0, already: 2 } });
    expect(await remindUnpaid(db, { botId: A, olderHours: 0, by: "seller" })).toEqual({
      ok: false,
      code: "bad_input",
    });
  });

  it("чужой магазин не напоминает по заказам A", async () => {
    const r = await remindUnpaid(pgliteV4(pg, { botId: B }), { botId: A, olderHours: 1, by: "x" });
    expect(r).toEqual({ ok: true, data: { queued: 0, already: 0 } });
  });

  it("текст покупателю на 4 языках: номер и остаток", () => {
    const n = {
      id: 1,
      botId: A,
      audience: "buyer",
      urgency: "now",
      kind: "pay_remind",
      caseId: null,
      orderId: orders[0]!.id,
      params: { order_no: 7, due_minor: 5000, currency: "KZT", buyer_id: "b" },
    } as unknown as QueuedNotification;
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const line = notificationLine(n, lang);
      expect(line).toContain("7");
      expect(line).toContain("50.00 KZT");
    }
  });
});
