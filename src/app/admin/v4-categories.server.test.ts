import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import {
  deleteV4Category,
  loadV4Categories,
  saveV4Category,
  setV4CategoryProducts,
} from "./v4-categories.server";

/**
 * Разделы каталога v4 в панели (153): создать, вложить, не замкнуть дерево,
 * отметить товары раздела (другие разделы товара не теряются), чужой магазин
 * не видит и не меняет.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a153";
const B = "bbbbbbbb-0000-4000-8000-00000000b153";
let pg: PGlite;
const ctxOf = (id: string) => ({ tenant: { id, settings: {} } }) as unknown as TenantContext;
const db = (id: string) => pgliteV4(pg, { botId: id });

beforeAll(async () => {
  pg = await v4Db();
  for (const id of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [id]);
}, 60_000);
afterAll(async () => pg?.close());

describe("разделы каталога в панели v4", () => {
  it("дерево без петель, товары раздела, другие разделы товара целы", async () => {
    const top = await saveV4Category(ctxOf(A), { name: "Одежда" }, db(A));
    if (!top.ok) throw new Error(top.code);
    const kid = await saveV4Category(ctxOf(A), { name: "Платья", parentId: top.value }, db(A));
    if (!kid.ok) throw new Error(kid.code);
    // Родителя нельзя положить в его же потомка.
    expect(
      await saveV4Category(ctxOf(A), { id: top.value, name: "Одежда", parentId: kid.value }, db(A)),
    ).toEqual({ ok: false, code: "bad_status" });
    const p = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Платье', 'file', 100) returning id",
        [A],
      )
    ).rows[0]!.id;
    expect(
      await setV4CategoryProducts(ctxOf(A), { categoryId: top.value, productIds: [p] }, db(A)),
    ).toEqual({ ok: true, changed: 1 });
    expect(
      await setV4CategoryProducts(ctxOf(A), { categoryId: kid.value, productIds: [p] }, db(A)),
    ).toEqual({ ok: true, changed: 1 });
    expect(
      await setV4CategoryProducts(ctxOf(A), { categoryId: top.value, productIds: [] }, db(A)),
    ).toEqual({ ok: true, changed: 1 });
    const v = (await loadV4Categories(ctxOf(A), db(A)))!;
    expect(v.categories.find((c) => c.id === kid.value)!.productIds).toEqual([p]);
    expect(v.categories.find((c) => c.id === top.value)!.productIds).toEqual([]);
    // Чужой магазин: не видит и не удаляет.
    expect((await loadV4Categories(ctxOf(B), db(B)))!.categories).toEqual([]);
    await expect(deleteV4Category(ctxOf(A), kid.value, db(B))).rejects.toThrow();
    expect(await deleteV4Category(ctxOf(B), kid.value, db(B))).toBe(false);
    expect(await deleteV4Category(ctxOf(A), kid.value, db(A))).toBe(true);
    // Товар удалённого раздела поднялся в родителя.
    const after = (await loadV4Categories(ctxOf(A), db(A)))!;
    expect(after.categories.map((c) => c.name)).toEqual(["Одежда"]);
    expect(after.categories[0]!.productIds).toEqual([p]);
  });
});
