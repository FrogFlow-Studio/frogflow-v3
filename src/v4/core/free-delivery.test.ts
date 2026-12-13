import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zoneLabel } from "../channels/checkout-card";
import { buttonShop } from "../channels/shop-hook";
import { moveStock, placeOrder } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";

/**
 * Бесплатная доставка от суммы (141, разбор 24.9): пороги v3 (delivery_free_from,
 * delivery_free_zones) магазин v4 теперь видит — сумма товаров не ниже порога,
 * плата за зону 0, в истории событие «delivery» с пометкой free.
 */

const A = "ffffffff-0000-4000-8000-000000000141";
const B = "eeeeeeee-0000-4000-8000-000000000141";
let pg: PGlite;
const db = (bot = A) => pgliteV4(pg, { botId: bot });

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => pg.close());

async function order(country: "KZ" | "RU" = "KZ") {
  const buyer = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, language) values ($1, 'ru') returning id",
      [A],
    )
  ).rows[0]!.id;
  const product = (
    await pg.query<{ id: string }>(
      `insert into v4.products (bot_id, title, kind, base_price_minor, track_stock, physical)
       values ($1, 'Торт', 'file', 500000, true, true) returning id`,
      [A],
    )
  ).rows[0]!.id;
  await moveStock(db(), {
    botId: A,
    productId: product,
    delta: 1,
    reason: "receipt",
    externalRef: `in-${product}`,
    by: "seller",
  });
  const placed = await placeOrder(db(), {
    botId: A,
    buyerId: buyer,
    country,
    productIds: [product],
    by: "bot",
  });
  if (!placed.ok) throw new Error(placed.code);
  return placed.value.id;
}

const money = async (id: string) =>
  (
    await pg.query<{ total_minor: string; delivery_minor: string; currency: string }>(
      "select total_minor::text total_minor, delivery_minor::text delivery_minor, currency from v4.orders where id = $1",
      [id],
    )
  ).rows[0]!;
const events = async (id: string) =>
  (
    await pg.query<{ detail: Record<string, unknown> }>(
      "select detail from v4.order_events where order_id = $1 and kind = 'delivery' order by id",
      [id],
    )
  ).rows.map((r) => r.detail);

const fulfil = (
  id: string,
  zone: string | null,
  fee: number | null,
  free: number | null,
  freeCurrency = "KZT",
) =>
  db().call("set_fulfillment", {
    p_bot_id: A,
    p_order_id: id,
    p_on: null,
    p_zone: zone,
    p_address: "Абая 1",
    p_flower: null,
    p_phone: null,
    p_zone_fee_minor: fee,
    p_zone_fee_currency: "KZT",
    p_free_from_minor: free,
    p_free_currency: freeCurrency,
  });

describe("бесплатная доставка от суммы (141)", () => {
  it("сумма товаров не ниже порога — доставка 0 и событие free; ниже — плата зоны", async () => {
    const id = await order();
    // Товар 5000 ₸, порог 4000 ₸ — бесплатно.
    await fulfil(id, "center", 150000, 400000);
    expect(await money(id)).toMatchObject({ total_minor: "500000", delivery_minor: "0" });
    expect((await events(id))[0]).toMatchObject({
      zone: "center",
      amount_minor: 0,
      free: true,
      free_from_minor: 400000,
      zone_minor: 150000,
    });
    // Ровно на пороге — тоже бесплатно; повтор той же зоны событий не множит.
    await fulfil(id, "center", 150000, 500000);
    expect((await money(id)).delivery_minor).toBe("0");
    expect(await events(id)).toHaveLength(1);
    // Порог выше суммы — плата зоны.
    await fulfil(id, "center", 150000, 600000);
    expect(await money(id)).toMatchObject({ total_minor: "650000", delivery_minor: "150000" });
    expect((await events(id)).at(-1)).not.toHaveProperty("free");
  });

  it("порог в базовой валюте переводится в валюту заказа курсом; курса нет — порог не применяется", async () => {
    await pg.query(
      "insert into v4.fx_rates (bot_id, currency, units_per_base) values ($1, 'RUB', 0.18)",
      [A],
    );
    const rub = await order("RU");
    // Порог 4000 ₸ × 0.18 = 720 ₽, товар дороже — бесплатно.
    await fulfil(rub, "center", 150000, 400000);
    expect((await money(rub)).delivery_minor).toBe("0");
    expect((await events(rub))[0]).toMatchObject({ free: true, free_from_minor: 72000 });

    const lost = await order("RU");
    await pg.query("delete from v4.fx_rates where bot_id = $1 and currency = 'RUB'", [A]);
    await fulfil(lost, "center", 150000, 400000);
    // Курса нет: ни платы, ни бесплатности — событие no_rate, продавец берёт доставку сам.
    expect((await events(lost))[0]).toMatchObject({ no_rate: true });
    expect((await events(lost))[0]).not.toHaveProperty("free");
  });

  it("порог в чужой валюте (ни заказа, ни базовая) не применяется", async () => {
    const id = await order();
    await fulfil(id, "center", 150000, 100, "USD");
    expect((await money(id)).delivery_minor).toBe("150000");
  });

  it("без порога — как в 119: плата зоны", async () => {
    const id = await order();
    await fulfil(id, "center", 150000, null);
    expect((await money(id)).delivery_minor).toBe("150000");
  });

  it("чужой магазин — отказ", async () => {
    const id = await order();
    await expect(
      pgliteV4(pg, { botId: B }).call("set_fulfillment", {
        p_bot_id: A,
        p_order_id: id,
        p_on: null,
        p_zone: "center",
        p_address: null,
        p_flower: null,
        p_phone: null,
        p_zone_fee_minor: 150000,
        p_zone_fee_currency: "KZT",
        p_free_from_minor: 1,
        p_free_currency: "KZT",
      }),
    ).rejects.toThrow(/foreign_bot/);
  });
});

describe("доставка пересчитывается после промокода (148)", () => {
  it("промокод опустил сумму ниже порога — доставка платная, событие в истории", async () => {
    const id = await order();
    // Товар 5000 ₸, порог 4000 ₸ — бесплатно.
    await fulfil(id, "center", 150000, 400000);
    expect(await money(id)).toMatchObject({ total_minor: "500000", delivery_minor: "0" });
    await pg.query(
      `insert into v4.promo_codes (bot_id, code, kind, value, currency, created_by)
       values ($1, 'MINUS2000', 'fixed', 200000, 'KZT', 'seller')`,
      [A],
    );
    const r = await db().call("apply_promo", {
      p_bot_id: A,
      p_order_id: id,
      p_code: "minus2000",
      p_by: "buyer",
    });
    expect(r[0]?.apply_promo).toMatchObject({ ok: true, total_minor: 450000 });
    // Товары 3000 ₸ < 4000 ₸: доставка 1500 ₸, итог 5000 − 2000 + 1500.
    expect(await money(id)).toMatchObject({ total_minor: "450000", delivery_minor: "150000" });
    expect((await events(id)).at(-1)).toMatchObject({
      repriced: true,
      amount_minor: 150000,
      total_minor: 450000,
    });
    expect((await events(id)).at(-1)).not.toHaveProperty("free");
  });

  it("без порога промокод доставку не трогает", async () => {
    const id = await order();
    await fulfil(id, "center", 150000, null);
    await pg.query(
      `insert into v4.promo_codes (bot_id, code, kind, value, created_by)
       values ($1, 'TEN148', 'percent', 10, 'seller')`,
      [A],
    );
    await db().call("apply_promo", {
      p_bot_id: A,
      p_order_id: id,
      p_code: "TEN148",
      p_by: "buyer",
    });
    expect(await money(id)).toMatchObject({ total_minor: "600000", delivery_minor: "150000" });
    expect(await events(id)).toHaveLength(1);
  });
});

describe("порог бесплатной доставки из настроек v3 до кнопки", () => {
  const Z1 = "11111111-1111-4111-8111-111111111111";
  const Z2 = "22222222-2222-4222-8222-222222222222";
  it("свой порог зоны важнее общего, подпись кнопки на 4 языках", () => {
    const shop = buttonShop(
      { vertical: "goods" } as never,
      { methods: [], physical: true } as never,
      {
        pickup: false,
        delivery: true,
        zones: [
          { id: Z1, name: "Центр", price: 1500 },
          { id: Z2.toUpperCase(), name: "Пригород", price: 3000 },
        ],
        zoneCurrency: "KZT",
        freeFrom: { currency: "KZT", general: 20000, zones: { [Z2]: 50000 } },
        dates: ["2026-12-20"],
        today: "2026-12-12",
      },
    );
    expect(shop.zones[0]).toMatchObject({ freeFromMinor: 2000000, freeCurrency: "KZT" });
    expect(shop.zones[1]).toMatchObject({ freeFromMinor: 5000000 });
    const z = shop.zones[0]!;
    expect(zoneLabel(z, "ru")).toBe("Центр · +1500 KZT (бесплатно от 20000 KZT)");
    expect(zoneLabel(z, "en")).toBe("Центр · +1500 KZT (free from 20000 KZT)");
    expect(zoneLabel(z, "kk")).toBe("Центр · +1500 KZT (20000 KZT бастап тегін)");
    expect(zoneLabel(z, "uz")).toBe("Центр · +1500 KZT (20000 KZT dan bepul)");
  });

  it("порогов нет — кнопка без пометки", () => {
    const shop = buttonShop(
      { vertical: "goods" } as never,
      { methods: [], physical: true } as never,
      {
        pickup: false,
        delivery: true,
        zones: [{ id: Z1, name: "Центр", price: 1500 }],
        zoneCurrency: "KZT",
        dates: ["2026-12-20"],
        today: "2026-12-12",
      },
    );
    expect(shop.zones[0]).not.toHaveProperty("freeFromMinor");
    expect(zoneLabel(shop.zones[0]!, "ru")).toBe("Центр · +1500 KZT");
  });
});
