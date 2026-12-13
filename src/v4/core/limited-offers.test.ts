import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import {
  listLimitedOffers,
  offerBadge,
  offerBadgeLine,
  saveLimitedOffer,
  stopLimitedOffer,
} from "./limited-offers";

/**
 * Ограниченные предложения (132, этап 9.13), как в v3: цена со скидкой в
 * v4.price_minor — сразу в заказе; лимит штук считает проданное с начала акции
 * (отменённые не в счёт); новая цена — доля для другой валюты; после конца или
 * остановки — снова обычная цена; панель видит свою цену без акции.
 */
const A = "a2a2a2a2-0000-4000-8000-00000000a132";
const B = "b2b2b2b2-0000-4000-8000-00000000b132";
let pg: PGlite;
const db = (bot = A) => pgliteV4(pg, { botId: bot });
let n = 0;

async function product(price = 1_000_000) {
  const p = await saveProduct(db(), {
    botId: A,
    title: `Свеча ${++n}`,
    kind: "file",
    priceMinor: price,
  });
  if (!p.ok) throw new Error(p.code);
  return p.value;
}

async function buy(productId: string) {
  const buyerId = await touchBuyer(db(), {
    botId: A,
    channel: "telegram",
    externalId: `lo-${++n}`,
    country: "KZ",
  });
  const o = await placeOrder(db(), {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [productId],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  const total = await pg.query<{ total_minor: number }>(
    "select total_minor from v4.orders where id = $1",
    [o.value.id],
  );
  return { id: o.value.id, total: Number(total.rows[0]!.total_minor) };
}

const price = async (productId: string, cur = "KZT") =>
  Number(
    (await pg.query<{ p: number }>("select v4.price_minor($1, $2, $3) p", [A, productId, cur]))
      .rows[0]!.p,
  );

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => pg.close());

describe("ограниченные предложения", () => {
  it("−20 % — заказ по новой цене, после остановки — обычная; панель видит свою цену", async () => {
    const p = await product();
    const made = await saveLimitedOffer(db(), {
      botId: A,
      productId: p,
      percent: 20,
      endsAt: inDays(3),
      by: "seller:o",
    });
    if (!made.ok) throw new Error(made.code);
    expect((await buy(p)).total).toBe(800_000);
    const own = await pg.query<{ amount_minor: number }>(
      "select amount_minor from v4.list_currency_prices($1, $2) where currency = 'KZT'",
      [A, p],
    );
    expect(own.rows.map((r) => Number(r.amount_minor))).toEqual([]);
    expect(await stopLimitedOffer(db(), A, made.value)).toEqual({ ok: true, value: true });
    expect(await stopLimitedOffer(db(), A, made.value)).toEqual({ ok: true, value: false });
    expect(await price(p)).toBe(1_000_000);
  });

  it("лимит 2 шт.: третья — обычная цена; отменённый заказ не в счёт", async () => {
    const p = await product();
    await saveLimitedOffer(db(), {
      botId: A,
      productId: p,
      percent: 50,
      endsAt: inDays(1),
      limit: 2,
      by: "seller:o",
    });
    expect(await offerBadge(db(), A, p)).toMatchObject({ percent: 50, left: 2 });
    const first = await buy(p);
    expect(first.total).toBe(500_000);
    expect((await buy(p)).total).toBe(500_000);
    expect(await offerBadge(db(), A, p)).toBeNull();
    expect((await buy(p)).total).toBe(1_000_000);
    // Проданное — все позиции с начала акции, как в v3; отменённый заказ не в счёт.
    const sold = async () =>
      (await listLimitedOffers(db(), A)).find((o) => o.productId === p)?.sold;
    expect(await sold()).toBe(3);
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 'buyer', closed_at = now() where id = $1",
      [first.id],
    );
    expect(await sold()).toBe(2);
  });

  it("новая цена: процент для бейджа, в другой валюте — та же доля", async () => {
    const p = await product(1_000_000);
    await pg.query(
      "insert into v4.product_prices (bot_id, product_id, currency, amount_minor) values ($1, $2, 'RUB', 200000)",
      [A, p],
    );
    const made = await saveLimitedOffer(db(), {
      botId: A,
      productId: p,
      newPriceMinor: 750_000,
      endsAt: inDays(2),
      by: "seller:o",
    });
    if (!made.ok) throw new Error(made.code);
    expect(await price(p)).toBe(750_000);
    expect(await price(p, "RUB")).toBe(150_000);
    const list = await listLimitedOffers(db(), A);
    expect(list.find((o) => o.id === made.value)).toMatchObject({
      percent: 25,
      newPriceMinor: 750_000,
      live: true,
    });
  });

  it("неверное: новая цена не ниже цены, конец в прошлом, чужой товар — отказ", async () => {
    const p = await product();
    expect(
      await saveLimitedOffer(db(), {
        botId: A,
        productId: p,
        newPriceMinor: 1_000_000,
        endsAt: inDays(1),
        by: "s",
      }),
    ).toEqual({ ok: false, code: "bad_status" });
    expect(
      await saveLimitedOffer(db(), {
        botId: A,
        productId: p,
        percent: 10,
        endsAt: inDays(-1),
        by: "s",
      }),
    ).toEqual({ ok: false, code: "bad_status" });
    expect(
      await saveLimitedOffer(db(B), {
        botId: B,
        productId: p,
        percent: 10,
        endsAt: inDays(1),
        by: "s",
      }),
    ).toEqual({ ok: false, code: "product_not_found" });
  });

  it("акция ещё не началась — цена обычная; строка карточки на 4 языках", async () => {
    const p = await product();
    await saveLimitedOffer(db(), {
      botId: A,
      productId: p,
      percent: 30,
      startsAt: inDays(1),
      endsAt: inDays(2),
      by: "s",
    });
    expect(await price(p)).toBe(1_000_000);
    const b = { percent: 30, endsAt: "2026-12-15T13:00:00.000Z", left: 3 };
    expect(offerBadgeLine("ru", b, "Asia/Almaty")).toBe(
      "🔥 Акция −30% до 15.12, 18:00, осталось 3 шт.",
    );
    expect(offerBadgeLine("kk", b, "Asia/Almaty")).toContain("дана қалды");
    expect(offerBadgeLine("en", { ...b, left: null }, "Asia/Almaty")).toMatch(
      /^🔥 Sale −30% until /,
    );
    expect(offerBadgeLine("uz", b, "Asia/Almaty")).toContain("dona qoldi");
  });
});
