import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { closeV4Giveaway, loadV4Giveaways, saveV4Giveaway } from "./v4-giveaways.server";

/**
 * «Розыгрыши (v4)» (092): продавец заводит розыгрыш, видит ссылку участия в боте и
 * страницу итогов; без бота — ссылки нет; чужой магазин розыгрыша не видит.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000092a1";
const B = "bbbbbbbb-0000-4000-8000-0000000092b1";
let pg: PGlite;
const ctxOf = (id: string, username?: string) =>
  ({
    tenant: { id, settings: { slug: "shop", ...(username ? { telegram: { username } } : {}) } },
    appUrl: "https://frogflow.tech",
  }) as unknown as TenantContext;

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("розыгрыши в панели v4", () => {
  it("создать, ссылка и страница итогов, закрыть; чужой магазин пуст", async () => {
    const db = pgliteV4(pg, { botId: A });
    const made = await saveV4Giveaway(
      ctxOf(A),
      {
        title: "Зима",
        prize: "Сертификат",
        endsAt: new Date(Date.now() + 86_400_000).toISOString(),
        winners: 1,
      },
      "admin:test",
      db,
    );
    if (!made.ok) throw new Error(made.reason);
    const view = await loadV4Giveaways(ctxOf(A, "shop_bot"), db);
    if (view.state !== "ready") throw new Error(view.state);
    expect(view.rows[0]).toMatchObject({
      id: made.id,
      status: "open",
      link: `https://t.me/shop_bot?start=gw_${made.id}`,
      page: `https://frogflow.tech/s/shop/giveaway/${made.id}`,
    });
    const noBot = await loadV4Giveaways(ctxOf(A), db);
    if (noBot.state !== "ready") throw new Error(noBot.state);
    expect(noBot.rows[0]!.link).toBeNull();
    expect(await closeV4Giveaway(ctxOf(A), made.id, db)).toEqual({ ok: true });
    const other = await loadV4Giveaways(ctxOf(B), pgliteV4(pg, { botId: B }));
    expect(other).toEqual({ state: "ready", rows: [] });
  });
});
