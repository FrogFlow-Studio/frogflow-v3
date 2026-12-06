import { imagePath } from "@/core/catalog/image-url";
import type { Locale } from "@/core/i18n/locale";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { RpcClient, V4Db } from "@/v4/core/db";
import { priceRange } from "./filters";
import { languageChips } from "./lang-filter";
import type { ProductFile } from "./product-files";
import type { CatalogSort } from "./sort";
import type { StoreProduct } from "./catalog";

/**
 * Витрина магазина v4 читает каталог v4 (решение Якова 06.12: после перехода
 * всё, что добавлено через v4, работает везде). Товар из панели v4 виден на
 * сайте, цена и фото — из v4. Чего в v4 нет — категорий, акций, наборов,
 * отзывов, предзаказа, — витрина v4 не показывает: фильтр по ним пустой.
 * Клуб (подписка) продаётся в боте, на витрине его нет. Цифровой товар без
 * файла не продаётся — как в v3 (productSellable).
 */

const LOCALES = new Set<Locale>(["ru", "kk", "en", "uz"]);

export type V4StoreRow = {
  id: string;
  parentId: string | null;
  title: string;
  variantLabel: string | null;
  description: string;
  kind: string;
  physical: boolean;
  priceMinor: number;
  currency: string;
  photos: string[];
  keywords: string[];
  trackStock: boolean;
  onHand: number | null;
  files: { name: string; lang: string | null }[];
  createdAt: string;
};

function rowOf(r: Record<string, unknown>): V4StoreRow {
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  const files = Array.isArray(r.files) ? (r.files as { name?: unknown; lang?: unknown }[]) : [];
  return {
    id: String(r.id),
    parentId: typeof r.parent_id === "string" ? r.parent_id : null,
    title: String(r.title ?? ""),
    variantLabel: typeof r.variant_label === "string" ? r.variant_label : null,
    description: typeof r.description === "string" ? r.description : "",
    kind: String(r.kind ?? ""),
    physical: r.physical === true,
    priceMinor: Number(r.price_minor ?? 0),
    currency: String(r.currency ?? "KZT"),
    photos: arr(r.photo_paths),
    keywords: arr(r.keywords),
    trackStock: r.track_stock === true,
    onHand: r.on_hand == null ? null : Number(r.on_hand),
    files: files.map((f) => ({
      name: typeof f.name === "string" ? f.name : "",
      lang: typeof f.lang === "string" ? f.lang : null,
    })),
    createdAt: String(r.created_at ?? ""),
  };
}

export async function v4StoreRows(db: V4Db, botId: string): Promise<V4StoreRow[]> {
  return (await db.call("store_products", { p_bot_id: botId })).map(rowOf);
}

const major = (minor: number) => Math.round(minor) / 100;
const inStockRow = (r: V4StoreRow) => r.physical === false || !r.trackStock || (r.onHand ?? 0) > 0;

function langsOf(rows: V4StoreRow[]): Locale[] {
  const set = new Set<Locale>();
  for (const r of rows)
    for (const f of r.files) if (f.lang && LOCALES.has(f.lang as Locale)) set.add(f.lang as Locale);
  return [...set];
}

/** Строки v4 → карточки витрины: верхний товар с вариантами; клубы и цифровое без файла — нет. */
export function v4StoreProducts(rows: V4StoreRow[], botId: string): StoreProduct[] {
  const variants = new Map<string, V4StoreRow[]>();
  for (const r of rows)
    if (r.parentId) variants.set(r.parentId, [...(variants.get(r.parentId) ?? []), r]);
  const out: StoreProduct[] = [];
  for (const p of rows) {
    if (p.parentId || p.kind !== "file") continue;
    const vs = variants.get(p.id) ?? [];
    const own = [p, ...vs];
    if (!p.physical && !own.some((r) => r.files.length > 0)) continue;
    const min = vs.length ? vs.reduce((a, b) => (b.priceMinor < a.priceMinor ? b : a)) : null;
    out.push({
      id: p.id,
      name: p.title,
      description: p.description,
      price: major(min ? min.priceMinor : p.priceMinor),
      priceFrom: vs.length > 1 && new Set(vs.map((v) => v.priceMinor)).size > 1,
      currency: p.currency,
      images: p.photos.map((path) => imagePath(botId, path)),
      variants: vs.map((v) => ({
        id: v.id,
        name: v.variantLabel ?? v.title,
        price: major(v.priceMinor),
        currency: v.currency,
        oldPrice: null,
      })),
      categoryIds: [],
      kind: p.physical ? "physical" : "digital",
      inStock: vs.length ? vs.some(inStockRow) : inStockRow(p),
      preorder: null,
      lowLeft: null,
      leadTimeDays: null,
      rating: null,
      languages: langsOf(own),
      offer: null,
      bundle: null,
    });
  }
  return out;
}

function matches(p: StoreProduct, row: V4StoreRow | undefined, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [p.name, p.description, ...(row?.keywords ?? [])].join(" ").toLowerCase();
  return needle.split(/\s+/).every((w) => hay.includes(w));
}

function sorted(items: StoreProduct[], rows: Map<string, V4StoreRow>, sort: CatalogSort) {
  if (sort === "price") return [...items].sort((a, b) => a.price - b.price || cmp(a.id, b.id));
  if (sort === "new")
    return [...items].sort(
      (a, b) =>
        cmp(rows.get(b.id)?.createdAt ?? "", rows.get(a.id)?.createdAt ?? "") || cmp(a.id, b.id),
    );
  return items;
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export type V4CatalogQuery = {
  q?: string;
  categoryId?: string | null;
  sort?: CatalogSort;
  lang?: string | null;
  inStock?: boolean;
  sale?: boolean;
  bundles?: boolean;
  minPrice?: number | null;
  maxPrice?: number | null;
};

/** Каталог v4 с фильтрами витрины. Категорий, акций и наборов в v4 нет — по ним пусто. */
export function v4CatalogList(
  rows: V4StoreRow[],
  botId: string,
  opts: V4CatalogQuery,
): { items: StoreProduct[]; languages: Locale[] } {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const all = v4StoreProducts(rows, botId);
  if (opts.categoryId || opts.sale || opts.bundles) return { items: [], languages: [] };
  const price = priceRange(opts.minPrice, opts.maxPrice);
  const listed = all.filter(
    (p) =>
      matches(p, byId.get(p.id), opts.q ?? "") &&
      (!opts.inStock || p.inStock) &&
      (price.min === null || p.price >= price.min) &&
      (price.max === null || p.price <= price.max),
  );
  const languages = languageChips(listed);
  const lang = opts.lang && languages.includes(opts.lang as Locale) ? opts.lang : null;
  const shown = lang ? listed.filter((p) => p.languages.includes(lang)) : listed;
  return { items: sorted(shown, byId, opts.sort ?? "catalog"), languages };
}

/** Файлы на странице товара: имя и язык, без ключей хранилища. */
export function v4ProductFiles(rows: V4StoreRow[], id: string): ProductFile[] {
  const own = rows.filter((r) => r.id === id || r.parentId === id);
  const out: ProductFile[] = [];
  for (const r of own)
    for (const f of r.files) {
      const lang = f.lang && LOCALES.has(f.lang as Locale) ? (f.lang as Locale) : "ru";
      out.push({ name: f.name, lang });
    }
  return out;
}

export async function v4Rows(ctx: TenantContext): Promise<V4StoreRow[]> {
  const { postgrestV4Db } = await import("@/v4/core/db");
  return v4StoreRows(postgrestV4Db(ctx.db as unknown as RpcClient), ctx.tenant.id);
}
