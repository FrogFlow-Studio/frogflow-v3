import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { listProducts } from "./platform";

const A = "aaaaaaaa-0000-4000-8000-000000000104";
let pg: PGlite;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("каталог постранично (разбор 9.3, миграция 104)", () => {
  it("1 201 товар читается целиком, по порядку, страница не больше 500", async () => {
    await pg.query(
      `insert into v4.products (bot_id, title, kind, base_price_minor, created_at)
       select $1, 'Товар ' || g, 'file', 1000, now() - make_interval(secs => 2000 - g)
       from generate_series(1, 1201) g`,
      [A],
    );
    const db = pgliteV4(pg, { botId: A });
    const page = await db.call("list_products", { p_bot_id: A, p_limit: 5000 });
    expect(page).toHaveLength(500);
    const all = await listProducts(db, A);
    expect(all).toHaveLength(1201);
    expect(new Set(all.map((p) => p.id)).size).toBe(1201);
    expect(all[0]!.title).toBe("Товар 1");
    expect(all.at(-1)!.title).toBe("Товар 1201");
  });
});
