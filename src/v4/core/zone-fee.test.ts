import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zoneLabel } from "../channels/checkout-card";
import { buttonShop } from "../channels/shop-hook";
import { moveStock, placeOrder } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";

/**
 * Цена зоны доставки входит в сумму заказа (119, находка 12.12): как в v3
 * (zoneFee). Деньги видны в истории заказа событием «delivery».
 */

const A = "ffffffff-0000-4000-8000-000000000119";
const B = "eeeeeeee-0000-4000-8000-000000000119";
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

const fulfil = (id: string, zone: string | null, fee: number | null, currency = "KZT", bot = A) =>
  db(bot).call("set_fulfillment", {
    p_bot_id: A,
    p_order_id: id,
    p_on: null,
    p_zone: zone,
    p_address: "Абая 1",
    p_flower: null,
    p_phone: null,
    p_zone_fee_minor: fee,
    p_zone_fee_currency: currency,
  });

describe("плата за зону доставки (119)", () => {
  it("платная зона прибавляется к сумме, смена зоны — заменяет, а не складывает", async () => {
    const id = await order();
    expect(await money(id)).toMatchObject({ total_minor: "500000", delivery_minor: "0" });
    expect((await fulfil(id, "center", 150000))[0]?.set_fulfillment).toBe(true);
    expect(await money(id)).toMatchObject({ total_minor: "650000", delivery_minor: "150000" });
    await fulfil(id, "far", 300000);
    expect(await money(id)).toMatchObject({ total_minor: "800000", delivery_minor: "300000" });
    // Повтор с той же ценой нового события не пишет.
    await fulfil(id, "far", 300000);
    // Бесплатная зона — плата снимается.
    await fulfil(id, "near", 0);
    expect(await money(id)).toMatchObject({ total_minor: "500000", delivery_minor: "0" });
    expect((await events(id)).map((e) => [e.zone, e.amount_minor, e.total_minor])).toEqual([
      ["center", 150000, 650000],
      ["far", 300000, 800000],
      ["near", 0, 500000],
    ]);
  });

  it("в другой валюте — курсом продавца вверх до целой единицы; курса нет — плата не берётся, событие no_rate", async () => {
    await pg.query(
      "insert into v4.fx_rates (bot_id, currency, units_per_base) values ($1, 'RUB', 0.18)",
      [A],
    );
    const rub = await order("RU");
    const before = await money(rub);
    expect(before.currency).toBe("RUB");
    await fulfil(rub, "center", 150000);
    // 1500 ₸ × 0.18 = 270 ₽ ровно.
    expect((await money(rub)).delivery_minor).toBe("27000");
    expect(Number((await money(rub)).total_minor) - Number(before.total_minor)).toBe(27000);
    await fulfil(rub, "center", 150100);
    // 1501 ₸ × 0.18 = 270.18 ₽ → 271 ₽.
    expect((await money(rub)).delivery_minor).toBe("27100");

    // Курс убрали после заказа.
    const lost = await order("RU");
    await pg.query("delete from v4.fx_rates where bot_id = $1 and currency = 'RUB'", [A]);
    expect((await money(lost)).currency).toBe("RUB");
    await fulfil(lost, "center", 150000);
    expect((await money(lost)).delivery_minor).toBe("0");
    expect((await events(lost))[0]).toMatchObject({ no_rate: true, zone_minor: 150000 });
  });

  it("валюта зоны ни заказа, ни базовая — плата не берётся, продавец видит событие", async () => {
    const id = await order();
    await fulfil(id, "center", 150000, "USD");
    expect((await money(id)).delivery_minor).toBe("0");
    expect((await events(id))[0]).toMatchObject({ no_rate: true, zone_currency: "USD" });
  });

  it("оплаченный заказ: смена платы — отказ, сумма прежняя", async () => {
    const id = await order();
    await fulfil(id, "center", 150000);
    await pg.query(
      `insert into v4.ledger (bot_id, book, order_id, kind, amount_minor, currency, method, external_ref, created_by)
       values ($1, 'sales', $2, 'payment', 100000, 'KZT', 'manual', 'zone-paid', 'seller')`,
      [A, id],
    );
    await expect(fulfil(id, "far", 300000)).rejects.toThrow(/order_paid/);
    expect((await money(id)).delivery_minor).toBe("150000");
    // Та же цена (адрес поправили) — можно.
    expect((await fulfil(id, "center", 150000))[0]?.set_fulfillment).toBe(true);
  });

  it("чужой магазин — отказ", async () => {
    const id = await order();
    await expect(fulfil(id, "center", 150000, "KZT", B)).rejects.toThrow(/foreign_bot/);
    expect((await money(id)).delivery_minor).toBe("0");
  });
});

describe("кнопка зоны", () => {
  it("платная зона показывает цену, бесплатная — только имя", () => {
    const label = { ru: "Центр", kk: "Орталық", en: "Center", uz: "Markaz" };
    expect(zoneLabel({ id: "c", label, feeMinor: 150000, currency: "KZT" }, "ru")).toBe(
      "Центр · +1500 KZT",
    );
    expect(zoneLabel({ id: "c", label, feeMinor: 150050, currency: "KZT" }, "en")).toBe(
      "Center · +1500.50 KZT",
    );
    expect(zoneLabel({ id: "c", label }, "uz")).toBe("Markaz");
    expect(zoneLabel({ id: "c", label, feeMinor: 0, currency: "KZT" }, "kk")).toBe("Орталық");
  });
});

describe("цена зоны из настроек v3", () => {
  it("цена зоны в домашней валюте продавца доходит до кнопки, бесплатная зона — без цены", () => {
    const shop = buttonShop(
      { vertical: "goods" } as never,
      { methods: [], physical: true } as never,
      {
        pickup: false,
        delivery: true,
        zones: [
          { id: "center", name: "Центр", price: 1500 },
          { id: "near", name: "Рядом", price: 0 },
        ],
        zoneCurrency: "KZT",
        dates: ["2026-12-20"],
        today: "2026-12-12",
      },
    );
    expect(shop.zones).toEqual([
      expect.objectContaining({ id: "center", feeMinor: 150000, currency: "KZT" }),
      expect.not.objectContaining({ feeMinor: expect.anything() }),
    ]);
  });
});
