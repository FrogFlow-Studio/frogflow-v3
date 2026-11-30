import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "@/v4/core/db";
import { closeOrder, recordPayment } from "@/v4/core/money/money";
import {
  advanceFulfillment,
  moveStock,
  placeOrder,
  saveProduct,
  touchBuyer,
} from "@/v4/core/platform";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { loadV4Orders, redactV4Orders } from "./v4-orders.server";

/**
 * «Заказы (v4)» (045): все заказы постранично без обрезки — 35 заказов при странице
 * 30 дают 30 + 5 и total 35; фильтры «ждут оплаты», «отправить», «выполнены»,
 * «отменены»; поиск по номеру; чужой магазин не видит заказов; схема не открыта —
 * «не подключена».
 */
const A = "aaaaaaaa-0000-4000-8000-0000000045a1";
const B = "bbbbbbbb-0000-4000-8000-0000000045b1";
let pg: PGlite;
const ctxOf = (id: string) => ({ tenant: { id } }) as unknown as TenantContext;
const ids: { id: string; no: number }[] = [];

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const db = pgliteV4(pg, { botId: A });
  const product = await saveProduct(db, {
    botId: A,
    title: "Ваза",
    kind: "file",
    priceMinor: 1000,
    trackStock: true,
  });
  if (!product.ok) throw new Error(product.code);
  const stocked = await moveStock(db, {
    botId: A,
    productId: product.value,
    delta: 100,
    reason: "receipt",
    externalRef: "arrival-1",
    by: "seller",
  });
  if (!stocked.ok) throw new Error(stocked.code);
  const buyerId = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: "orders-page",
    country: "KZ",
    name: "Дина",
  });
  for (let i = 0; i < 35; i++) {
    const o = await placeOrder(db, {
      botId: A,
      buyerId,
      country: "KZ",
      productIds: [product.value],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    ids.push({ id: o.value.id, no: o.value.no });
  }
  // №1 оплачен (к отправке), №2 оплачен и отдан, №3 отменён; остальные ждут оплаты.
  for (const [i, ref] of [
    [0, "p-1"],
    [1, "p-2"],
  ] as const) {
    const r = await recordPayment(db, {
      botId: A,
      orderId: ids[i]!.id,
      amountMinor: 1000,
      currency: "KZT",
      method: "transfer",
      externalRef: ref,
      by: "seller",
    });
    if (!r.ok) throw new Error(r.code);
  }
  for (const step of ["accepted", "working", "ready", "handed"] as const) {
    const r = await advanceFulfillment(db, { botId: A, orderId: ids[1]!.id, step, by: "seller" });
    if (!r.ok) throw new Error(r.code);
  }
  const c = await closeOrder(db, {
    botId: A,
    orderId: ids[2]!.id,
    status: "cancelled",
    reason: "передумала",
    by: "buyer",
  });
  if (!c.ok) throw new Error(c.code);
}, 120_000);
afterAll(async () => {
  await pg?.close();
});

describe("«Заказы (v4)»", () => {
  it("35 заказов: страница 30, «ещё» — остальные 5, ни одного не потеряно и не повторено", async () => {
    const db = pgliteV4(pg, { botId: A });
    const first = await loadV4Orders(ctxOf(A), { filter: "all", no: null, after: null }, db);
    if (first.state !== "ready") throw new Error(first.state);
    expect(first.total).toBe(35);
    expect(first.rows).toHaveLength(30);
    expect(first.next).not.toBeNull();
    const second = await loadV4Orders(ctxOf(A), { filter: "all", no: null, after: first.next }, db);
    if (second.state !== "ready") throw new Error(second.state);
    expect(second.rows).toHaveLength(5);
    expect(second.next).toBeNull();
    const seen = [...first.rows, ...second.rows].map((r) => r.no).sort((a, b) => a - b);
    expect(seen).toEqual(ids.map((i) => i.no).sort((a, b) => a - b));
    expect(first.rows[0]).toMatchObject({ buyerName: "Дина", items: ["Ваза"] });
  });

  it("фильтры и поиск по номеру", async () => {
    const db = pgliteV4(pg, { botId: A });
    const nos = async (filter: "unpaid" | "ship" | "done" | "closed") => {
      const v = await loadV4Orders(ctxOf(A), { filter, no: null, after: null }, db);
      if (v.state !== "ready") throw new Error(v.state);
      return { total: v.total, nos: v.rows.map((r) => r.no) };
    };
    expect(await nos("ship")).toEqual({ total: 1, nos: [ids[0]!.no] });
    expect(await nos("done")).toEqual({ total: 1, nos: [ids[1]!.no] });
    expect(await nos("closed")).toEqual({ total: 1, nos: [ids[2]!.no] });
    expect((await nos("unpaid")).total).toBe(32);
    const one = await loadV4Orders(ctxOf(A), { filter: "all", no: ids[0]!.no, after: null }, db);
    expect(one.state === "ready" && one.rows.map((r) => [r.no, r.nextStep])).toEqual([
      [ids[0]!.no, "accepted"],
    ]);
  });

  it("чужой магазин заказов не видит; схема не открыта — «не подключена»", async () => {
    const asB = await loadV4Orders(
      ctxOf(B),
      { filter: "all", no: null, after: null },
      pgliteV4(pg, { botId: B }),
    );
    expect(asB).toEqual({ state: "ready", total: 0, rows: [], next: null });
    const closed: V4Db = {
      call: () =>
        Promise.reject(
          serverFailure("v4.shop_ready не выполнилась: PGRST106 schema must be one of"),
        ),
    };
    expect(await loadV4Orders(ctxOf(A), { filter: "all", no: null, after: null }, closed)).toEqual({
      state: "not_connected",
    });
  });

  it("бухгалтеру — те же заказы и деньги без имени покупателя", async () => {
    const view = await loadV4Orders(
      ctxOf(A),
      { filter: "all", no: ids[0]!.no, after: null },
      pgliteV4(pg, { botId: A }),
    );
    if (view.state !== "ready") throw new Error(view.state);
    expect(view.rows[0]!.buyerName).toBe("Дина");
    const red = redactV4Orders(view);
    if (red.state !== "ready") throw new Error(red.state);
    expect(red.rows[0]!.buyerName).toBeNull();
    expect(red.rows[0]!.totalMinor).toBe(view.rows[0]!.totalMinor);
    expect(red.rows[0]!.no).toBe(view.rows[0]!.no);
  });
});
