import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { v4Db } from "../test/pg";
import { PUBLIC_V3 } from "../test/public-v3";

/**
 * Товары v3 не в основной валюте магазина (дыра 6, миграция 160) на настоящем
 * Postgres: цена в основной валюте — по курсу вверх до целой единицы, своя цена в
 * валюте товара — как в v3; повтор copy_from_public дописывает файлы и склад.
 */

const BOT = "6c7e0000-0000-4000-8000-000000000001";
const P1 = "6c7e0000-0000-4000-8000-0000000000a1";
const P3 = "6c7e0000-0000-4000-8000-0000000000a3";
const P4 = "6c7e0000-0000-4000-8000-0000000000a4";
const V3 = "6c7e0000-0000-4000-8000-0000000000e3";
const T2 = "6c7e0000-0000-4000-8000-0000000000b2";
// Единиц валюты за 1 USD: 1 RUB = 5 KZT.
const RATES = { USD: 1, KZT: 500, RUB: 100 };
let pg: PGlite;

const copyOther = async (rates: unknown) =>
  (
    await pg.query<{ r: Record<string, unknown> }>("select v4.copy_other_currency($1, $2) r", [
      BOT,
      JSON.stringify(rates),
    ])
  ).rows[0]!.r;

beforeAll(async () => {
  pg = await v4Db();
  await pg.exec(PUBLIC_V3);
  await pg.query("insert into public.bots values ($1, '{}', '{}')", [BOT]);
  await pg.query(
    `insert into public.products (id, bot_id, name, price, currency, is_active, fulfillment_kind, stock_quantity) values
      ($1, $4, 'Тетрадь', 1500, 'KZT', true, 'digital', null),
      ($2, $4, 'Курс по-русски', 990, 'RUB', true, 'digital', null),
      ($3, $4, 'Странное', 10, 'XYZ', true, 'physical', 3)`,
    [P1, P3, P4, BOT],
  );
  await pg.query("insert into public.product_variants values ($1, $2, $3, 'A5', 1200, 0)", [
    V3,
    BOT,
    P3,
  ]);
  await pg.query(
    "insert into public.product_material_files (bot_id, product_id, language, file_path, file_name) values ($1, $2, 'ru', 'files/kurs.pdf', 'kurs.pdf')",
    [BOT, P3],
  );
  await pg.query(
    "insert into public.vip_tariffs values ($1, $2, 'Клуб', 500, 'RUB', 30, null, true)",
    [T2, BOT],
  );
  await pg.query("select v4.copy_from_public($1)", [BOT]);
});

afterAll(async () => {
  await pg.close();
});

describe("перенос товаров не в основной валюте", () => {
  it("без курса ничего не переносит и считает, сколько ждёт курса", async () => {
    const r = await copyOther({});
    expect(r).toMatchObject({
      copied: { products: 0, variants: 0, clubs: 0, own_prices: 0 },
      currency: "KZT",
      no_rate: { products: 2, clubs: 1 },
    });
    expect([...(r.currencies as string[])].sort()).toEqual(["RUB", "XYZ"]);
  });

  it("с курсом: цена в тенге по курсу вверх, своя цена в рублях; без курса — остаётся в v3", async () => {
    const r = await copyOther(RATES);
    expect(r).toMatchObject({
      copied: { products: 1, variants: 1, clubs: 1, own_prices: 3 },
      no_rate: { products: 1, clubs: 0 },
    });
    const prices = await pg.query<{
      id: string;
      kzt: number;
      rub: number;
      parent_id: string | null;
    }>(
      `select id, parent_id, v4.price_minor($1, id, 'KZT')::int kzt, v4.price_minor($1, id, 'RUB')::int rub
       from v4.products where bot_id = $1 and id in ($2, $3, $4) order by base_price_minor`,
      [BOT, P3, V3, T2],
    );
    expect(prices.rows).toEqual([
      { id: T2, parent_id: null, kzt: 250000, rub: 50000 },
      { id: P3, parent_id: null, kzt: 495000, rub: 99000 },
      { id: V3, parent_id: P3, kzt: 600000, rub: 120000 },
    ]);
    const club = await pg.query<{ kind: string; term: string }>(
      "select kind, term::text term from v4.products where id = $1",
      [T2],
    );
    expect(club.rows[0]).toEqual({ kind: "club", term: "30 days" });
    const p4 = await pg.query("select 1 from v4.products where id = $1", [P4]);
    expect(p4.rows).toEqual([]);
  });

  it("повтор copy_from_public дописывает файлы; повтор переноса ничего не задваивает", async () => {
    await pg.query("select v4.copy_from_public($1)", [BOT]);
    const files = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.product_files where bot_id = $1 and product_id = $2",
      [BOT, P3],
    );
    expect(files.rows[0]!.n).toBe(1);
    const again = await copyOther(RATES);
    expect(again).toMatchObject({ copied: { products: 0, variants: 0, clubs: 0, own_prices: 0 } });
    const n = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.product_prices where bot_id = $1 and currency = 'RUB'",
      [BOT],
    );
    expect(n.rows[0]!.n).toBe(3);
  });

  it("заказ варианта из России — в рублях по своей цене, из Казахстана — в тенге", async () => {
    await pg.query(
      "insert into v4.buyers (id, bot_id) values ('6c7e0000-0000-4000-8000-0000000000f1', $1)",
      [BOT],
    );
    const ru = await pg.query<{ currency: string; total_minor: number }>(
      "select currency, total_minor::int total_minor from v4.create_order($1, '6c7e0000-0000-4000-8000-0000000000f1', 'RU', array[$2]::uuid[])",
      [BOT, V3],
    );
    expect(ru.rows[0]).toEqual({ currency: "RUB", total_minor: 120000 });
    const kz = await pg.query<{ currency: string; total_minor: number }>(
      "select currency, total_minor::int total_minor from v4.create_order($1, '6c7e0000-0000-4000-8000-0000000000f1', 'KZ', array[$2]::uuid[])",
      [BOT, V3],
    );
    expect(kz.rows[0]).toEqual({ currency: "KZT", total_minor: 600000 });
  });
});
