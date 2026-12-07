import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeOrder } from "../core/money/money";
import { moveStock, productStock, saveProduct, setPreorder, touchBuyer } from "../core/platform";
import { createOffer, pressBuy } from "../seller/offers";
import { pgliteV4, v4Db } from "../test/pg";
import { productCard } from "./card";

/**
 * Склад в чате и предзаказ (106, разбор 18.4). НАХОДКА: заказ из чата (claim_offer)
 * не списывал остаток, а отмена прибавляла склад. Теперь «Купить» списывает,
 * последний товар уходит одному покупателю, отмена возвращает ровно списанное;
 * предзаказ принимает заказ без остатка и пишет событие в историю заказа.
 */
const A = "aaaaaaaa-0000-4000-8000-000000000106";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const stock = async (id: string) =>
  Number((await db().call("stock_on_hand", { p_bot_id: A, p_product_id: id }))[0]?.stock_on_hand);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

async function vase(title: string, qty: number): Promise<string> {
  const p = await saveProduct(db(), {
    botId: A,
    title,
    kind: "file",
    priceMinor: 4000,
    trackStock: true,
  });
  if (!p.ok) throw new Error(p.code);
  if (qty > 0)
    await moveStock(db(), {
      botId: A,
      productId: p.value,
      delta: qty,
      reason: "receipt",
      externalRef: `in:${title}`,
      by: "seller",
    });
  return p.value;
}

async function buy(productId: string, chat: string) {
  const buyerId = await touchBuyer(db(), {
    botId: A,
    channel: "telegram",
    externalId: chat,
    country: "KZ",
  });
  const o = await createOffer(db(), { botId: A, buyerId, productIds: [productId], mode: "live" });
  if (!o.ok) throw new Error(o.reason);
  return pressBuy(db(), { botId: A, buyerId, offerId: o.offer.offerId });
}

describe("склад в чате и предзаказ", () => {
  it("«Купить» списывает остаток; последний товар — одному; отмена возвращает", async () => {
    const id = await vase("Ваза", 1);
    const first = await buy(id, "s1");
    expect(first.kind).toBe("order");
    expect(await stock(id)).toBe(0);
    const second = await buy(id, "s2");
    expect(second).toEqual({ kind: "refused", reason: "sold_out" });
    const orders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders o join v4.order_items i on i.order_id = o.id where i.product_id = $1",
      [id],
    );
    expect(orders.rows[0]!.n).toBe(1);
    if (first.kind !== "order") throw new Error("нет заказа");
    const closed = await closeOrder(db(), {
      botId: A,
      orderId: first.orderId,
      status: "cancelled",
      reason: "передумал",
      by: "buyer",
    });
    expect(closed.ok).toBe(true);
    expect(await stock(id)).toBe(1);
  });

  it("отмена заказа без списания склад не прибавляет", async () => {
    const id = await vase("Чаша", 0);
    expect(await setPreorder(db(), { botId: A, productId: id, on: true, from: null })).toBe(true);
    const got = await buy(id, "s3");
    if (got.kind !== "order") throw new Error(got.kind);
    await closeOrder(db(), {
      botId: A,
      orderId: got.orderId,
      status: "cancelled",
      reason: "передумал",
      by: "buyer",
    });
    expect(await stock(id)).toBe(0);
  });

  it("предзаказ: заказ без остатка, событие в истории, карточка с датой отправки", async () => {
    const id = await vase("Кувшин", 0);
    expect(await productStock(db(), A, id)).toEqual({ soldOut: true, preorder: null });
    const sold = productCard({
      title: "Кувшин",
      totalMinor: 4000,
      currency: "KZT",
      offerId: "OFF1",
      lang: "ru",
      stock: { soldOut: true, preorder: null },
    });
    expect(sold.text).toContain("Нет в наличии");
    expect(sold.buttons.some((b) => b.data.startsWith("offer:"))).toBe(false);
    await setPreorder(db(), { botId: A, productId: id, on: true, from: "2027-01-15" });
    const facts = await productStock(db(), A, id);
    expect(facts).toEqual({ soldOut: true, preorder: { from: "2027-01-15" } });
    const card = productCard({
      title: "Кувшин",
      totalMinor: 4000,
      currency: "KZT",
      offerId: "OFF2",
      lang: "ru",
      stock: facts!,
    });
    expect(card.text).toContain("Предзаказ: отправка с 15.01.2027");
    expect(card.buttons[0]!.data).toBe("offer:OFF2");
    const got = await buy(id, "s4");
    expect(got.kind).toBe("order");
    if (got.kind !== "order") return;
    const ev = await pg.query<{ from: string }>(
      "select detail->>'from' as from from v4.order_events where order_id = $1 and kind = 'preorder'",
      [got.orderId],
    );
    expect(ev.rows).toEqual([{ from: "2027-01-15" }]);
    expect(await stock(id)).toBe(0);
  });

  it("товар без склада предзаказ не держит", async () => {
    const p = await saveProduct(db(), { botId: A, title: "Файл", kind: "file", priceMinor: 100 });
    if (!p.ok) throw new Error(p.code);
    expect(await setPreorder(db(), { botId: A, productId: p.value, on: true, from: null })).toBe(
      false,
    );
    expect(await productStock(db(), A, p.value)).toBeUndefined();
  });
});
