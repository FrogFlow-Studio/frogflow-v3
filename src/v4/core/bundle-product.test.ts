import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, productStock, saveProduct, stocktake, touchBuyer } from "./platform";
import { closeOrder } from "./money/money";
import { pgliteV4, v4Db } from "../test/pg";
import { normalizeBundleParts, productBundle, setProductBundle } from "./bundle-product";

/**
 * Товар-набор (122, этап 9.2), как в v3: продажа набора списывает составляющие,
 * отмена возвращает, составляющей не хватает — «закончился»; набор в наборе — отказ;
 * карточка видит, сколько наборов собирается.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a122";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
let shampoo = "";
let balm = "";
let kit = "";
let n = 0;

async function product(title: string, trackStock: boolean) {
  const r = await saveProduct(db(), {
    botId: A,
    title,
    kind: "file",
    priceMinor: 300_000,
    physical: true,
    trackStock,
  });
  if (!r.ok) throw new Error(r.code);
  return r.value;
}

async function stock(id: string, target: number) {
  const r = await stocktake(db(), {
    botId: A,
    productId: id,
    target,
    externalRef: `t-${id}-${++n}`,
    by: "test",
  });
  if (!r.ok) throw new Error(r.code);
}

async function onHand(id: string) {
  const r = await pg.query<{ n: number }>("select v4.stock_on_hand($1, $2)::int n", [A, id]);
  return r.rows[0]!.n;
}

async function buyKit() {
  const buyerId = await touchBuyer(db(), {
    botId: A,
    channel: "telegram",
    externalId: `kit-${++n}`,
    country: "KZ",
  });
  return placeOrder(db(), { botId: A, buyerId, country: "KZ", productIds: [kit], by: "buyer" });
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  shampoo = await product("Шампунь", true);
  balm = await product("Бальзам", true);
  kit = await product("Набор шампунь + бальзам", false);
}, 60_000);
afterAll(async () => pg.close());

describe("состав набора", () => {
  it("повторы складываются, штуки 1–99", () => {
    expect(
      normalizeBundleParts([
        { productId: "a", qty: 1 },
        { productId: "a", qty: 2 },
      ]),
    ).toEqual([{ productId: "a", qty: 3 }]);
    expect(normalizeBundleParts([{ productId: "a", qty: 0 }])).toBeNull();
  });

  it("сохраняется; набор в наборе и сам в себе — отказ", async () => {
    expect(
      await setProductBundle(db(), {
        botId: A,
        productId: kit,
        parts: [
          { productId: shampoo, qty: 1 },
          { productId: balm, qty: 2 },
        ],
        by: "seller",
      }),
    ).toEqual({ ok: true, items: 2, active: true });
    const other = await product("Большой набор", false);
    expect(
      await setProductBundle(db(), {
        botId: A,
        productId: other,
        parts: [{ productId: kit, qty: 1 }],
        by: "seller",
      }),
    ).toEqual({ ok: false, code: "nested" });
    expect(
      await setProductBundle(db(), {
        botId: A,
        productId: kit,
        parts: [{ productId: kit, qty: 1 }],
        by: "seller",
      }),
    ).toEqual({ ok: false, code: "bad_items" });
  });
});

describe("продажа набора", () => {
  it("списывает составляющие, отмена возвращает; карточка видит, сколько наборов собирается", async () => {
    await stock(shampoo, 3);
    await stock(balm, 4);
    expect((await productBundle(db(), A, kit)).onHand).toBe(2);
    expect(await productStock(db(), A, kit)).toEqual({ soldOut: false, preorder: null });
    const o = await buyKit();
    expect(o.ok).toBe(true);
    expect(await onHand(shampoo)).toBe(2);
    expect(await onHand(balm)).toBe(2);
    expect((await productBundle(db(), A, kit)).onHand).toBe(1);
    if (!o.ok) return;
    const c = await closeOrder(db(), {
      botId: A,
      orderId: o.value.id,
      status: "cancelled",
      reason: "передумала",
      by: "buyer",
    });
    expect(c.ok).toBe(true);
    expect(await onHand(shampoo)).toBe(3);
    expect(await onHand(balm)).toBe(4);
  });

  it("составляющей не хватает — набор закончился, ничего не списано", async () => {
    await stock(balm, 1);
    expect(await productStock(db(), A, kit)).toEqual({ soldOut: true, preorder: null });
    const o = await buyKit();
    expect(o).toMatchObject({ ok: false });
    expect(await onHand(shampoo)).toBe(3);
    expect(await onHand(balm)).toBe(1);
  });

  it("пустой состав выключает набор: товар продаётся как обычный", async () => {
    expect(
      await setProductBundle(db(), { botId: A, productId: kit, parts: [], by: "seller" }),
    ).toEqual({ ok: true, items: 0, active: false });
    expect(await productStock(db(), A, kit)).toBeUndefined();
    const o = await buyKit();
    expect(o.ok).toBe(true);
    expect(await onHand(balm)).toBe(1);
  });
});
