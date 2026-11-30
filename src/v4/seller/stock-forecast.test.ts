import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { forecastLine, stockForecast } from "./stock-forecast";

/**
 * Прогноз «кончается» (072): 21 продажа за 28 дней при остатке 3 — хватит на 4
 * дня; продажи старше окна не считаются; товар без продаж и без склада — не в
 * прогнозе; закончившийся — первым с 0; чужой магазин не видит.
 */
const A = "aaaa0072-0000-4000-8000-000000007201";
const B = "bbbb0072-0000-4000-8000-000000007202";
const NOW = new Date("2026-12-20T10:00:00Z");
const D = 86_400_000;
let pg: PGlite;
let n = 0;

async function product(title: string, track = true) {
  return (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, track_stock) values ($1, $2, 'file', 1000, $3) returning id",
      [A, title, track],
    )
  ).rows[0]!.id;
}
async function move(id: string, delta: number, reason: string, daysAgo: number) {
  n += 1;
  await pg.query(
    "insert into v4.stock_moves (bot_id, product_id, delta, reason, external_ref, created_by, created_at) values ($1, $2, $3, $4, $5, 't', $6)",
    [A, id, delta, reason, `f-${n}`, new Date(NOW.getTime() - daysAgo * D).toISOString()],
  );
}

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const vase = await product("Ваза");
  await move(vase, 30, "receipt", 40);
  await move(vase, -6, "sale", 35); // старше окна
  for (let i = 0; i < 21; i++) await move(vase, -1, "sale", 27 - i);
  const cup = await product("Чашка");
  await move(cup, 100, "receipt", 30);
  await move(cup, -2, "sale", 10);
  const plate = await product("Тарелка");
  await move(plate, 5, "receipt", 20);
  await move(plate, -5, "sale", 3);
  const idle = await product("Подставка");
  await move(idle, 10, "receipt", 20);
  await product("Курс", false);
}, 60_000);
afterAll(async () => pg?.close());

describe("прогноз «кончается»", () => {
  it("на сколько дней хватит; скоро кончится — первым", async () => {
    const f = await stockForecast(pgliteV4(pg, { botId: A }), A, { now: NOW });
    expect(f.days).toBe(28);
    expect(f.rows.map((r) => [r.title, r.onHand, r.sold, r.daysLeft])).toEqual([
      ["Тарелка", 0, 5, 0],
      ["Ваза", 3, 21, 4],
      ["Чашка", 98, 2, 1372],
    ]);
    expect(forecastLine(f.rows[1]!, f.days, "ru")).toBe(
      "Ваза: осталось 3 шт., хватит примерно на 4 дн. (продано 21 за 28 дн.)",
    );
    expect(forecastLine(f.rows[0]!, f.days, "kk")).toBe("Тарелка: таусылды (28 күнде 5 сатылды)");
  });

  it("окно меняется; чужой магазин пуст", async () => {
    const f = await stockForecast(pgliteV4(pg, { botId: A }), A, { now: NOW, days: 10 });
    // Чашка продана ровно 10 дней назад — на границе окна, не считается.
    expect(f.rows.map((r) => [r.title, r.sold, r.daysLeft])).toEqual([
      ["Тарелка", 5, 0],
      ["Ваза", 3, 10],
    ]);
    expect((await stockForecast(pgliteV4(pg, { botId: B }), B, { now: NOW })).rows).toEqual([]);
  });
});
