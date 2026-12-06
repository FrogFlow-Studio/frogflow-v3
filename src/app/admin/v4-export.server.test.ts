import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordPayment } from "@/v4/core/money/money";
import { placeOrder, saveProduct, touchBuyer } from "@/v4/core/platform";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { v4BuyersCsv, v4OrdersCsv, v4TakeoutFiles } from "./v4-export.server";

/**
 * Выгрузка v4 в Excel (046): все заказы по страницам без потерь и повторов (страница 2
 * при 5 заказах), период в днях магазина, формула в имени не исполняется, заголовки на
 * языке продавца; покупатели с контактами и числом оплаченных заказов; чужой магазин пуст.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000046a1";
const B = "bbbbbbbb-0000-4000-8000-0000000046b1";
const TZ = "Asia/Almaty";
let pg: PGlite;

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const db = pgliteV4(pg, { botId: A });
  const product = await saveProduct(db, {
    botId: A,
    title: "Гайд",
    kind: "file",
    priceMinor: 250_000,
  });
  if (!product.ok) throw new Error(product.code);
  const buyerId = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: "555",
    country: "KZ",
    name: "=HYPERLINK(1)",
  });
  for (let i = 0; i < 5; i++) {
    const o = await placeOrder(db, {
      botId: A,
      buyerId,
      country: "KZ",
      productIds: [product.value],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    if (i === 0) {
      const p = await recordPayment(db, {
        botId: A,
        orderId: o.value.id,
        amountMinor: 250_000,
        currency: "KZT",
        method: "transfer",
        externalRef: "x-1",
        by: "seller",
      });
      if (!p.ok) throw new Error(p.code);
    }
  }
  // Два заказа — в прошлом месяце по часам Алматы.
  await pg.query(
    `update v4.orders set created_at = '2026-10-15T10:00:00+05' where bot_id = $1
       and no in (select no from v4.orders where bot_id = $1 order by no desc limit 2)`,
    [A],
  );
}, 120_000);
afterAll(async () => {
  await pg?.close();
});

describe("выгрузка v4 в Excel", () => {
  it("все заказы страницами по 2: пять строк, без повторов; формула обезврежена", async () => {
    const r = await v4OrdersCsv(pgliteV4(pg, { botId: A }), {
      botId: A,
      tz: TZ,
      lang: "ru",
      from: null,
      to: null,
      pageSize: 2,
    });
    expect(r.count).toBe(5);
    const lines = r.csv.replace(/^\uFEFF/, "").split("\r\n");
    expect(lines[0]).toBe(
      "Номер;Дата;Статус;Оплата;Сумма;Внесено;Долг;Валюта;Деньги;Покупатель;Страна;Контакты;Товары;Шаг выдачи;Трек-номер",
    );
    const nos = lines.slice(1).map((l) => Number(l.split(";")[0]));
    expect(new Set(nos).size).toBe(5);
    expect(lines.slice(1).every((l) => l.includes(";'=HYPERLINK(1);"))).toBe(true);
    expect(lines.some((l) => l.includes(";2500.00;2500.00;0.00;KZT;paid;"))).toBe(true);
    expect(lines[1]).toContain("telegram:555");
  });

  it("период в днях магазина: октябрь — два заказа; заголовки на казахском", async () => {
    const r = await v4OrdersCsv(pgliteV4(pg, { botId: A }), {
      botId: A,
      tz: TZ,
      lang: "kk",
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(r.count).toBe(2);
    expect(r.csv).toContain("Нөмір;Күні");
    expect(r.csv).toContain("2026-10-15 10:00");
  });

  it("покупатели: контакты, заказов 5, оплачено 1; чужой магазин — пусто", async () => {
    const r = await v4BuyersCsv(pgliteV4(pg, { botId: A }), { botId: A, tz: TZ, lang: "en" });
    expect(r.count).toBe(1);
    expect(r.csv.split("\r\n")[1]).toMatch(/^'=HYPERLINK\(1\);.*;KZ;;telegram:555;5;1;/);
    const other = await v4OrdersCsv(pgliteV4(pg, { botId: B }), {
      botId: B,
      tz: TZ,
      lang: "ru",
      from: null,
      to: null,
    });
    expect(other.count).toBe(0);
  });

  it("«Забрать мои данные»: заказы и покупатели v4 в архиве; нет магазина в v4 — пусто", async () => {
    const files = await v4TakeoutFiles(pgliteV4(pg, { botId: A }), {
      botId: A,
      tz: TZ,
      lang: "ru",
    });
    expect(files.map((f) => f.name)).toEqual(["v4/orders.csv", "v4/buyers.csv"]);
    expect(files[0]!.data.split("\n").filter(Boolean)).toHaveLength(6);
    const none = "cccccccc-0000-4000-8000-0000000046c1";
    expect(
      await v4TakeoutFiles(pgliteV4(pg, { botId: none }), { botId: none, tz: TZ, lang: "ru" }),
    ).toEqual([]);
  });
});
