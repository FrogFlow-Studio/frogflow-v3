import { attempt, type V4Db, type V4Result } from "./db";

/**
 * Категории каталога v4 (153, вопрос 9). Дерево, как в v3: parent_id, порядок,
 * «показывать». У товара — список категорий; покупатель видит товар в каждой.
 */
export type Category = {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  visible: boolean;
  /** Основные товары категории, любой статус (порядок — по созданию). */
  productIds: string[];
};

export async function listCategories(db: V4Db, botId: string): Promise<Category[]> {
  const raw = (await db.call("list_categories", { p_bot_id: botId }))[0]?.list_categories;
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    parentId: r.parent_id == null ? null : String(r.parent_id),
    sortOrder: Number(r.sort_order ?? 0),
    visible: r.is_visible !== false,
    productIds: Array.isArray(r.product_ids) ? (r.product_ids as unknown[]).map(String) : [],
  }));
}

export function saveCategory(
  db: V4Db,
  input: {
    botId: string;
    id?: string | null;
    name: string;
    parentId?: string | null;
    sortOrder?: number | null;
    visible?: boolean | null;
  },
): Promise<V4Result<string>> {
  return attempt(async () => {
    const r = await db.call("save_category", {
      p_bot_id: input.botId,
      p_id: input.id ?? null,
      p_name: input.name,
      p_parent_id: input.parentId ?? null,
      p_sort: input.sortOrder ?? null,
      p_visible: input.visible ?? null,
    });
    return String(r[0]?.save_category ?? "");
  });
}

export async function deleteCategory(db: V4Db, botId: string, id: string): Promise<boolean> {
  const r = await db.call("delete_category", { p_bot_id: botId, p_id: id });
  return r[0]?.delete_category === true;
}

export function setProductCategories(
  db: V4Db,
  input: { botId: string; productId: string; ids: string[] },
): Promise<V4Result<string[]>> {
  return attempt(async () => {
    const r = await db.call("set_product_categories", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_ids: input.ids,
    });
    const v = r[0]?.set_product_categories;
    return Array.isArray(v) ? v.map(String) : [];
  });
}

/** Категория по названию (верхний уровень, без учёта регистра); нет — создаётся. */
export async function ensureCategory(
  db: V4Db,
  botId: string,
  name: string,
): Promise<string | null> {
  const r = await db.call("ensure_category", { p_bot_id: botId, p_name: name });
  const id = r[0]?.ensure_category;
  return id ? String(id) : null;
}

/**
 * Что показать покупателю на уровне `at` (null — верх): видимые подкатегории, в
 * которых (вместе с их потомками) есть показанные товары, и товары самой
 * категории. На верхнем уровне — товары без видимой категории, чтобы ни один
 * товар не пропал из каталога. Порядок товаров — порядок `active`.
 */
export function categoryLevel(
  categories: Category[],
  active: string[],
  at: string | null,
): { cats: Category[]; products: string[] } {
  const visible = categories.filter((c) => c.visible);
  const live = new Set(active);
  const kids = new Map<string | null, Category[]>();
  for (const c of visible) {
    const k = c.parentId && visible.some((p) => p.id === c.parentId) ? c.parentId : null;
    kids.set(k, [...(kids.get(k) ?? []), c]);
  }
  const has = new Map<string, boolean>();
  const nonEmpty = (c: Category, seen = new Set<string>()): boolean => {
    if (has.has(c.id)) return has.get(c.id)!;
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    const v =
      c.productIds.some((id) => live.has(id)) ||
      (kids.get(c.id) ?? []).some((k) => nonEmpty(k, seen));
    has.set(c.id, v);
    return v;
  };
  const cats = (kids.get(at) ?? [])
    .filter((c) => nonEmpty(c))
    .sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1),
    );
  if (at === null) {
    const placed = new Set(visible.flatMap((c) => c.productIds));
    return { cats, products: active.filter((id) => !placed.has(id)) };
  }
  const own = new Set(visible.find((c) => c.id === at)?.productIds ?? []);
  return { cats, products: active.filter((id) => own.has(id)) };
}

/** Родитель видимой категории (null — верх). */
export function parentOf(categories: Category[], id: string): string | null {
  const c = categories.find((x) => x.id === id);
  if (!c?.parentId) return null;
  return categories.some((p) => p.id === c.parentId && p.visible) ? c.parentId : null;
}
