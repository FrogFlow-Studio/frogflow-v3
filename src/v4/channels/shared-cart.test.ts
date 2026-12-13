import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { todayInTz } from "@/core/fulfillment/pure";
import {
  cleanLines,
  clearCart,
  markCartOffered,
  readCart,
  saveCart,
  type CartLine,
} from "../core/cart/cart";
import { touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { orderActOf } from "./card";
import { buttonShop, runShopHook, v4ShopFacts, type CardPost, type ShopEvent } from "./shop-hook";
import { buyInShop } from "./shop-window";

/**
 * Одна корзина на чат и Mini App (115; разбор 10.7, 19.1, 9.6): Mini App пишет
 * корзину в базу, чат показывает «Корзина (N)» и делает из неё предложение,
 * заказ из корзины — с любой стороны — её очищает, чужой заказ её не трогает.
 */

const A = "c4c4c4c4-0000-4000-8000-000000000115";
const CHAT = "880115";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const ids: Record<string, string> = {};

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold')`,
    [A],
  );
  for (const [k, title, price] of [
    ["a", "Гайд", 300000],
    ["b", "Чек-лист", 200000],
    ["c", "Курс", 900000],
  ] as const) {
    ids[k] = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, $2, 'file', $3, false) returning id",
        [A, title, price],
      )
    ).rows[0]!.id;
  }
}, 60_000);
afterAll(async () => pg.close());

const line = (productId: string, name = "x"): CartLine => ({
  productId,
  variantId: null,
  qty: 1,
  kind: "digital",
  name,
  price: 1000,
  currency: "KZT",
  image: null,
});

async function buyer(externalId: string): Promise<string> {
  return touchBuyer(db(), { botId: A, channel: "telegram", externalId, country: "KZ" });
}

describe("корзина в базе", () => {
  it("пустая — версия 0; запись по версии; два окна не затирают друг друга", async () => {
    const b = await buyer("7001");
    expect(await readCart(db(), A, b)).toEqual({ lines: [], rev: 0, offerId: null });
    expect(await saveCart(db(), A, b, [line(ids.a!)], 0)).toBe(1);
    // Второе окно с той же старой версией 0 — отказ, а не тихая перезапись.
    expect(await saveCart(db(), A, b, [line(ids.b!)], 0)).toBeNull();
    expect(await saveCart(db(), A, b, [line(ids.b!)], 5)).toBeNull();
    const now = await readCart(db(), A, b);
    expect(now.lines.map((l) => l.productId)).toEqual([ids.a]);
    expect(await saveCart(db(), A, b, [line(ids.a!), line(ids.b!)], now.rev)).toBe(2);
  });

  it("битые строки и повторы отбрасываются, больше 10 не бывает, цифровое — одно", () => {
    const many = Array.from({ length: 14 }, (_, i) =>
      line(`0f0f0f0f-0000-4000-8000-${String(i).padStart(12, "0")}`),
    );
    expect(cleanLines(many)).toHaveLength(10);
    expect(
      cleanLines([line(ids.a!), line(ids.a!), { productId: "x" }, { ...line(ids.b!), qty: 7 }]),
    ).toEqual([line(ids.a!), { ...line(ids.b!), qty: 1 }]);
    expect(cleanLines([{ ...line(ids.c!), kind: "physical", qty: 500 }])[0]!.qty).toBe(99);
  });

  it("очистка по предложению — только если предложение из корзины", async () => {
    const b = await buyer("7002");
    await saveCart(db(), A, b, [line(ids.a!)], 0);
    expect(await markCartOffered(db(), A, b, 1, "ABCDEFGH")).toBe(true);
    expect(await markCartOffered(db(), A, b, 9, "ZZZZZZZZ")).toBe(false);
    expect(await clearCart(db(), A, b, { offerId: "ZZZZZZZZ" })).toBe(false);
    expect((await readCart(db(), A, b)).lines).toHaveLength(1);
    expect(await clearCart(db(), A, b, { offerId: "abcdefgh" })).toBe(true);
    expect(await readCart(db(), A, b)).toMatchObject({ lines: [], rev: 2, offerId: null });
  });

  it("другой магазин чужую корзину не видит", async () => {
    const b = await buyer("7003");
    await saveCart(db(), A, b, [line(ids.a!)], 0);
    const other = "d4d4d4d4-0000-4000-8000-000000000115";
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [other]);
    expect((await readCart(pgliteV4(pg, { botId: other }), other, b)).lines).toEqual([]);
  });
});

function chat(chatId: string) {
  const seen: CardPost[] = [];
  let n = 0;
  let shop: ReturnType<typeof buttonShop> | null = null;
  const tap = async (t: ShopEvent["tap"]) => {
    shop ??= buttonShop({ vertical: "courses" } as never, await v4ShopFacts(db(), A), {
      pickup: true,
      delivery: true,
      zones: [],
      dates: [],
      today: todayInTz("Asia/Almaty"),
    });
    return runShopHook(db(), {
      botId: A,
      shop,
      send: async (m) => {
        seen.push(m);
        return { outcome: "sent" as const, messageId: `m${seen.length}` };
      },
      event: { eventId: `${chatId}-${++n}`, channel: "telegram", chatId, windowOpen: true, tap: t },
    });
  };
  const press = (data: string) => tap({ kind: "button", data });
  return { seen, tap, press, last: () => seen.at(-1)! };
}

const act = (b: { data: string }) => orderActOf(b.data)?.act ?? b.data;

describe("корзина Mini App в чате", () => {
  it("«Корзина (2)» в каталоге, одно предложение с итогом, оплата очищает корзину", async () => {
    const c = chat(CHAT);
    await c.tap({ kind: "start" });
    expect(c.last().buttons.map((b) => b.data)).not.toContain("basket");
    const b = await buyer(CHAT);
    await saveCart(db(), A, b, [line(ids.a!, "Гайд"), line(ids.b!, "Чек-лист")], 0);
    await c.tap({ kind: "start" });
    const list = c.last();
    const basket = list.buttons.find((x) => x.data === "basket");
    expect(basket?.label).toBe("Корзина (2)");
    await c.press("basket");
    const card = c.last();
    expect(card.text).toContain("Гайд");
    expect(card.text).toContain("Чек-лист");
    expect(card.text).toMatch(/5\s?000/);
    const cart = await readCart(db(), A, b);
    expect(cart.offerId).not.toBeNull();
    // Mini App до оплаты видит те же товары.
    expect(cart.lines).toHaveLength(2);
    await c.press(card.buttons[0]!.data);
    await c.press("lang:ru");
    await c.press("country:KZ");
    await c.press("pay:transfer");
    expect(act(c.last().buttons[0]!)).toBe("receipt");
    expect((await readCart(db(), A, b)).lines).toEqual([]);
    // Пустая корзина — кнопки нет.
    await c.tap({ kind: "start" });
    expect(c.last().buttons.map((x) => x.data)).not.toContain("basket");
  });

  it("заказ по другому предложению корзину не трогает", async () => {
    const id = "880116";
    const c = chat(id);
    const b = await buyer(id);
    await saveCart(db(), A, b, [line(ids.c!, "Курс")], 0);
    await c.tap({ kind: "start" });
    await c.press(`open:${ids.a}`);
    await c.press(c.last().buttons[0]!.data);
    await c.press("lang:ru");
    await c.press("country:KZ");
    await c.press("pay:transfer");
    expect(act(c.last().buttons[0]!)).toBe("receipt");
    expect((await readCart(db(), A, b)).lines.map((l) => l.productId)).toEqual([ids.c]);
  });
});

describe("заказ из Mini App", () => {
  it("ровно корзина — корзина пустеет; другие товары — остаётся", async () => {
    const b = await buyer("7010");
    await saveCart(db(), A, b, [line(ids.a!), line(ids.b!)], 0);
    const other = await buyInShop(db(), {
      botId: A,
      telegramId: "7010",
      country: "KZ",
      productIds: [ids.c!],
      claimId: "cart-other-1",
    });
    expect(other.ok).toBe(true);
    expect((await readCart(db(), A, b)).lines).toHaveLength(2);
    const fromCart = await buyInShop(db(), {
      botId: A,
      telegramId: "7010",
      country: "KZ",
      productIds: [ids.b!, ids.a!],
      claimId: "cart-own-1",
    });
    expect(fromCart.ok).toBe(true);
    expect((await readCart(db(), A, b)).lines).toEqual([]);
  });
});

/**
 * Корзина с сайта магазина v4 (154): сайт кладёт позиции под одноразовый токен,
 * бот по ?start=wc_<токен> забирает их один раз и показывает корзину с «Купить».
 */
describe("корзина с сайта → бот v4", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  it("ссылка открывает корзину с итогом; второй раз — обычный каталог", async () => {
    const { sha256 } = await import("../core/access/access");
    await db().call("create_cart_handoff", {
      p_bot_id: A,
      p_token_sha256: sha256(TOKEN),
      p_items: [
        { product_id: ids.a, product_variant_id: null, quantity: 1 },
        { product_id: ids.b, product_variant_id: null, quantity: 1 },
      ],
    });
    const c = chat("880201");
    await c.tap({ kind: "start", payload: `wc_${TOKEN}` });
    const card = c.last();
    expect(card.text).toContain("Гайд");
    expect(card.text).toContain("Чек-лист");
    expect(card.text).toMatch(/5\s?000/);
    const other = chat("880202");
    await other.tap({ kind: "start", payload: `wc_${TOKEN}` });
    // Уже забранная ссылка — обычный каталог, а не та же корзина.
    expect(other.last().text).toMatch(/^1\/1\n/);
    const claimed = await pg.query<{ n: number }>(
      "select count(*)::int as n from v4.cart_handoffs where claimed_at is not null",
    );
    expect(claimed.rows[0]!.n).toBe(1);
  });

  it("позиции → id: вариант важнее товара, штуки до 5, битое отбрасывается", async () => {
    const { handoffIds } = await import("./turn/entry");
    const v = "0f0f0f0f-0000-4000-8000-000000000001";
    expect(
      handoffIds([
        { product_id: ids.a, quantity: 2 },
        { product_id: ids.c, product_variant_id: v, quantity: 99 },
        { product_id: "x" },
      ]),
    ).toEqual([ids.a, ids.a, v, v, v, v, v]);
  });
});
