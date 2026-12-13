import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, type V4Db, type V4Result } from "@/v4/core/db";
import {
  deleteCategory,
  listCategories,
  saveCategory,
  setProductCategories,
  type Category,
} from "@/v4/core/categories";
import { listProducts } from "@/v4/core/platform";
import { shopReady } from "@/v4/screens/actions";

/** Разделы каталога v4 в панели (153): список, правка, товары раздела. */
type Ctx = Pick<TenantContext, "db" | "tenant">;

export type V4CategoriesView = {
  categories: Category[];
  products: Array<{ id: string; title: string; archived: boolean }>;
};

export async function loadV4Categories(
  ctx: Ctx,
  db: V4Db = v4DbOf(ctx),
): Promise<V4CategoriesView | null> {
  if (!(await shopReady(db, ctx.tenant.id))) return null;
  const [categories, products] = await Promise.all([
    listCategories(db, ctx.tenant.id),
    listProducts(db, ctx.tenant.id),
  ]);
  return {
    categories,
    products: products.map((p) => ({ id: p.id, title: p.title, archived: p.status !== "active" })),
  };
}

export function saveV4Category(
  ctx: Ctx,
  input: {
    id?: string;
    name: string;
    parentId?: string | null;
    sortOrder?: number;
    visible?: boolean;
  },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  return saveCategory(db, { botId: ctx.tenant.id, ...input });
}

export function deleteV4Category(ctx: Ctx, id: string, db: V4Db = v4DbOf(ctx)) {
  return deleteCategory(db, ctx.tenant.id, id);
}

/**
 * Товары раздела: отмеченные получают раздел, снятые — теряют; остальные разделы
 * товара не трогаются. Список разделов товара читается из базы перед записью.
 */
export async function setV4CategoryProducts(
  ctx: Ctx,
  input: { categoryId: string; productIds: string[] },
  db: V4Db = v4DbOf(ctx),
): Promise<{ ok: true; changed: number } | { ok: false; code: string }> {
  const cats = await listCategories(db, ctx.tenant.id);
  if (!cats.some((c) => c.id === input.categoryId)) return { ok: false, code: "not_found" };
  const want = new Set(input.productIds);
  const current = new Map<string, string[]>();
  for (const c of cats)
    for (const pid of c.productIds) current.set(pid, [...(current.get(pid) ?? []), c.id]);
  const main = (await listProducts(db, ctx.tenant.id)).map((p) => p.id);
  let changed = 0;
  for (const pid of main) {
    const had = current.get(pid) ?? [];
    const has = had.includes(input.categoryId);
    if (has === want.has(pid)) continue;
    const ids = has ? had.filter((x) => x !== input.categoryId) : [...had, input.categoryId];
    const r = await setProductCategories(db, { botId: ctx.tenant.id, productId: pid, ids });
    if (!r.ok) return { ok: false, code: r.code };
    changed++;
  }
  return { ok: true, changed };
}
