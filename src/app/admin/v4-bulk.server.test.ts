import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { lastFulfillmentStep } from "@/v4/core/depth";
import { recordPayment } from "@/v4/core/money/money";
import { moveStock, placeOrder, saveProduct, touchBuyer } from "@/v4/core/platform";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { advanceV4Order, bulkAdvanceV4 } from "./v4-today.server";

/**
 * Шаг выдачи «один раз»: кнопка шлёт шаг, который видел продавец, — двойной клик не
 * проскакивает через шаг. Массовое «следующий шаг»: три заказа сразу, повтор того же
 * списка ничего не двигает (skipped), чужой магазин чужие заказы не двигает.
 */
const A = "a5a5a5a5-0000-4000-8000-000000006301";
const B = "b5b5b5b5-0000-4000-8000-000000006302";
let pg: PGlite;
const ctxOf = (id: string) => ({ tenant: { id } }) as unknown as TenantContext;
const orders: string[] = [];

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
    delta: 10,
    reason: "receipt",
    externalRef: "bulk-in",
    by: "seller",
  });
  if (!stocked.ok) throw new Error(stocked.code);
  const buyerId = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: "bulk",
    country: "KZ",
    name: "Ая",
  });
  for (let i = 0; i < 4; i++) {
    const o = await placeOrder(db, {
      botId: A,
      buyerId,
      country: "KZ",
      productIds: [product.value],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    const p = await recordPayment(db, {
      botId: A,
      orderId: o.value.id,
      amountMinor: 1000,
      currency: "KZT",
      method: "transfer",
      externalRef: `bulk-pay-${i}`,
      by: "seller",
    });
    if (!p.ok) throw new Error(p.code);
    orders.push(o.value.id);
  }
}, 120_000);
afterAll(async () => pg?.close());

const stepOf = (orderId: string) =>
  lastFulfillmentStep(pgliteV4(pg, { botId: A }), { botId: A, orderId });

describe("шаг выдачи v4", () => {
  it("двойной клик с одним шагом — один шаг, второй bad_step", async () => {
    const db = pgliteV4(pg, { botId: A });
    const id = orders[3]!;
    const one = await advanceV4Order(ctxOf(A), { orderId: id, by: "s", step: "accepted" }, db);
    const two = await advanceV4Order(ctxOf(A), { orderId: id, by: "s", step: "accepted" }, db);
    expect(one).toEqual({ ok: true, value: "accepted" });
    expect(two).toMatchObject({ ok: false, code: "bad_step" });
    expect(await stepOf(id)).toBe("accepted");
  });

  it("массово: три заказа на «принят», повтор — skipped, чужой магазин не двигает", async () => {
    const db = pgliteV4(pg, { botId: A });
    const items = orders.slice(0, 3).map((orderId) => ({ orderId, step: "accepted" as const }));
    expect(await bulkAdvanceV4(ctxOf(A), { items, by: "s" }, db)).toEqual({ done: 3, skipped: 0 });
    expect(await bulkAdvanceV4(ctxOf(A), { items, by: "s" }, db)).toEqual({ done: 0, skipped: 3 });
    for (const id of orders.slice(0, 3)) expect(await stepOf(id)).toBe("accepted");
    const foreign = await bulkAdvanceV4(
      ctxOf(B),
      { items: [{ orderId: orders[0]!, step: "working" }], by: "x" },
      pgliteV4(pg, { botId: B }),
    );
    expect(foreign).toEqual({ done: 0, skipped: 1 });
    expect(await stepOf(orders[0]!)).toBe("accepted");
  });
});
