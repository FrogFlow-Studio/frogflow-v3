import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { loadV4Buyers, V4_BUYERS_PAGE } from "./v4-buyer.server";

/** «Покупатели (v4)»: страницы по ключу без потерь и повторов, чужой магазин не виден. */
const A = "a1a1a1a1-0000-4000-8000-0000000000b1";
const B = "b1b1b1b1-0000-4000-8000-0000000000b2";
let pg: PGlite;
const ctx = { tenant: { id: A }, db: {} } as unknown as Pick<TenantContext, "db" | "tenant">;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
  await pg.query(
    `insert into v4.buyers (bot_id, name, country, language, created_at)
     select $1, 'Покупатель ' || g, 'KZ', 'ru', now() - make_interval(mins => g)
       from generate_series(1, $2::int) g`,
    [A, V4_BUYERS_PAGE + 2],
  );
  await pg.query("insert into v4.buyers (bot_id, name) values ($1, 'Чужой')", [B]);
}, 60_000);
afterAll(async () => pg?.close());

describe("покупатели v4", () => {
  it("две страницы: 50 + 2, без повторов, новые сверху, чужих нет", async () => {
    const db = pgliteV4(pg, { botId: A });
    const one = await loadV4Buyers(ctx, {}, db);
    if (one.state !== "ready") throw new Error(one.state);
    expect(one.rows).toHaveLength(V4_BUYERS_PAGE);
    expect(one.rows[0]!.name).toBe("Покупатель 1");
    expect(one.next).not.toBeNull();
    const two = await loadV4Buyers(ctx, { afterAt: one.next!.at, afterId: one.next!.id }, db);
    if (two.state !== "ready") throw new Error(two.state);
    expect(two.rows).toHaveLength(2);
    expect(two.next).toBeNull();
    const ids = [...one.rows, ...two.rows].map((r) => r.buyerId);
    expect(new Set(ids).size).toBe(V4_BUYERS_PAGE + 2);
    expect([...one.rows, ...two.rows].some((r) => r.name === "Чужой")).toBe(false);
  });
});
