import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { NICHE_TEMPLATES } from "@/core/templates/niches";
import { createOrder } from "@/v4/core/money/money";
import { listProducts } from "@/v4/core/platform";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { applyV4Starter, publishV4Product, starterItems } from "./v4-starter.server";

/**
 * Примеры ниши в пустой каталог v4 (137, этап 10.7): кладутся скрытыми,
 * покупатель их не купит, пока продавец не нажал «Показать покупателям»;
 * второй набор — только в пустой каталог, даже при двух одновременных вызовах.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a137";
const B = "bbbbbbbb-0000-4000-8000-00000000b137";
const C = "cccccccc-0000-4000-8000-00000000c137";
let pg: PGlite;
const ctxOf = (id: string, vertical = "confectionery", default_locale = "ru") =>
  ({ tenant: { id, vertical, settings: { default_locale } } }) as unknown as TenantContext;

beforeAll(async () => {
  pg = await v4Db();
  for (const id of [A, B, C])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [id]);
}, 60_000);
afterAll(async () => pg?.close());

describe("примеры ниши в v4", () => {
  it("кладутся скрытыми с пометкой «Пример», покупатель их не купит; повтор — каталог не пуст", async () => {
    const ctx = ctxOf(A);
    const r = await applyV4Starter(ctx, pgliteV4(pg, { botId: A }));
    expect(r).toEqual({ ok: true, value: NICHE_TEMPLATES.confectionery.products.length });
    const list = await listProducts(pgliteV4(pg, { botId: A }), A);
    expect(list.length).toBe(NICHE_TEMPLATES.confectionery.products.length);
    expect(list.every((p) => p.status === "archived" && p.title.startsWith("Пример · "))).toBe(
      true,
    );
    // Торты — вещь: признак вещи из шаблона.
    expect(list.some((p) => p.physical)).toBe(true);

    const buyer = (
      await pg.query<{ id: string }>(
        "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', 'b') returning id",
        [A],
      )
    ).rows[0]!.id;
    const order = () =>
      createOrder(pgliteV4(pg, { botId: A }), {
        botId: A,
        buyerId: buyer,
        country: "KZ",
        productIds: [list[0]!.id],
        by: "bot",
      });
    expect((await order()).ok).toBe(false);

    expect(await applyV4Starter(ctx, pgliteV4(pg, { botId: A }))).toEqual({
      ok: false,
      code: "catalog_not_empty",
    });

    expect(await publishV4Product(ctx, list[0]!.id, pgliteV4(pg, { botId: A }))).toEqual({
      ok: true,
      value: true,
    });
    expect(await publishV4Product(ctx, list[0]!.id, pgliteV4(pg, { botId: A }))).toEqual({
      ok: true,
      value: false,
    });
    expect((await order()).ok).toBe(true);
  });

  it("два одновременных вызова кладут один набор", async () => {
    const ctx = ctxOf(B, "flowers", "kk");
    const rs = await Promise.all([
      applyV4Starter(ctx, pgliteV4(pg, { botId: B })),
      applyV4Starter(ctx, pgliteV4(pg, { botId: B })),
    ]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    const list = await listProducts(pgliteV4(pg, { botId: B }), B);
    expect(list.length).toBe(NICHE_TEMPLATES.flowers.products.length);
    expect(list[0]!.title.startsWith("Үлгі · ")).toBe(true);
  });

  it("чужой магазин не трогается: ни набор, ни показ", async () => {
    expect(await applyV4Starter(ctxOf(C), pgliteV4(pg, { botId: A }))).toEqual({
      ok: false,
      code: "foreign_bot",
    });
    const a = (await listProducts(pgliteV4(pg, { botId: A }), A)).find(
      (p) => p.status === "archived",
    )!;
    expect(await publishV4Product(ctxOf(C), a.id, pgliteV4(pg, { botId: C }))).toEqual({
      ok: true,
      value: false,
    });
    expect((await listProducts(pgliteV4(pg, { botId: C }), C)).length).toBe(0);
  });

  it("цена шаблона — целые деньги, в базе копейки/тиыны", () => {
    const items = starterItems(ctxOf(A, "digital", "en").tenant);
    expect(items[0]!.title.startsWith("Example · ")).toBe(true);
    expect(items[0]!.priceMinor).toBe(NICHE_TEMPLATES.digital.products[0]!.price * 100);
    expect(items.every((i) => !i.physical)).toBe(true);
  });
});
