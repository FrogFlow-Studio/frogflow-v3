import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { v4NotReady } from "../core/db";
import { pgliteV4, v4Db } from "../test/pg";
import { v4ShopFacts } from "./shop-hook";

/**
 * Разбор 4.9 (097): флаг v4 без переноса — строки v4.shops нет. Раньше первый
 * покупатель падал на внешнем ключе (500, тишина); теперь до любой записи —
 * «v4 не подключена», как без схемы: вебхук 503, площадка повторит.
 */
const A = "acacacac-0000-4000-8000-00000000c097";
const NONE = "bcbcbcbc-0000-4000-8000-00000000c097";
let pg: PGlite;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("магазин без строки в v4 (097)", () => {
  it("перенесённый — факты есть; без строки — «не подключена», покупатель не записан", async () => {
    expect((await v4ShopFacts(pgliteV4(pg, { botId: A }), A)).home).toBe("KZ");
    const err = await v4ShopFacts(pgliteV4(pg, { botId: NONE }), NONE).catch((e: unknown) => e);
    expect(v4NotReady(err)).toBe(true);
    const buyers = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.buyers where bot_id = $1",
      [NONE],
    );
    expect(buyers.rows[0]!.n).toBe(0);
  });
});
