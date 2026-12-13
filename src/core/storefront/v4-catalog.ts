import { imagePath } from "@/core/catalog/image-url";
import type { Locale } from "@/core/i18n/locale";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { priceRange } from "./filters";
import { languageChips } from "./lang-filter";
import type { ProductFile } from "./product-files";
import type { CatalogSort } from "./sort";
import type { StoreProduct } from "./catalog";
import type { StoreBundle } from "./bundles";
import { publicBuyerName, type PublicReview } from "@/core/reviews/photos";
import { categorySubtree, productOnStorefront, visibleCategoryIds } from "./categories";

/**
 * Витрина магазина v4 читает каталог v4 (решение Якова 06.12: после перехода
 * всё, что добавлено через v4, работает везде). Товар из панели v4 виден на
 * сайте, цена и фото — из v4. Разделы, акции, наборы, оценки, предзаказ и
 * «С этим берут» — из v4.store_extras (154), как в v3: скрытый раздел прячет
 * свои товары, цена акции — та же, что посчитает заказ. Клуб (подписка)
 * продаётся в боте, на витрине его нет. Цифровой товар без файла не продаётся —
 * как в v3 (productSellable).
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

export type V4StoreCategory = {
  id: string;
  name: string;
  parent_id: string | null;
  is_visible: boolean;
};
export type V4ProductExtra = {
  categoryIds: string[];
  preorder: boolean;
  preorderFrom: string | null;
  offer: {
    percent: number;
    endsAt: string;
    left: number | null;
    tz: string;
    priceMinor: number;
    listMinor: number;
  } | null;
  rating: { avg: number; count: number } | null;
  bundle: {
    onHand: number | null;
    partsMinor: number | null;
    items: { title: string; variantLabel: string | null; qty: number; active: boolean }[];
  } | null;
  pairs: string[];
};
export type V4Extras = { categories: V4StoreCategory[]; products: Map<string, V4ProductExtra> };
export const NO_EXTRAS: V4Extras = { categories: [], products: new Map() };

const str = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) =>
  v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);

export function extrasOf(raw: unknown): V4Extras {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const cats = Array.isArray(o.categories) ? (o.categories as Record<string, unknown>[]) : [];
  const prods = Array.isArray(o.products) ? (o.products as Record<string, unknown>[]) : [];
  const products = new Map<string, V4ProductExtra>();
  for (const p of prods) {
    const offer = p.offer as Record<string, unknown> | null;
    const rating = p.rating as Record<string, unknown> | null;
    const bundle = p.bundle as Record<string, unknown> | null;
    const items = Array.isArray(bundle?.items) ? (bundle!.items as Record<string, unknown>[]) : [];
    products.set(String(p.id), {
      categoryIds: Array.isArray(p.category_ids) ? p.category_ids.map(String) : [],
      preorder: p.preorder === true,
      preorderFrom: str(p.preorder_from)?.slice(0, 10) ?? null,
      offer:
        offer && num(offer.price_minor) != null && num(offer.list_minor) != null
          ? {
              percent: Number(offer.percent ?? 0),
              endsAt: String(offer.ends_at ?? ""),
              left: num(offer.left),
              tz: str(offer.tz) ?? "Asia/Almaty",
              priceMinor: num(offer.price_minor)!,
              listMinor: num(offer.list_minor)!,
            }
          : null,
      rating:
        rating && Number(rating.count) > 0
          ? { avg: Number(rating.avg), count: Number(rating.count) }
          : null,
      bundle: bundle
        ? {
            onHand: num(bundle.on_hand),
            partsMinor: num(bundle.parts_minor),
            items: items.map((i) => ({
              title: String(i.title ?? ""),
              variantLabel: str(i.variant_label),
              qty: Number(i.qty ?? 1),
              active: i.status === "active",
            })),
          }
        : null,
      pairs: Array.isArray(p.pairs) ? p.pairs.map(String) : [],
    });
  }
  return {
    categories: cats.map((c) => ({
      id: String(c.id),
      name: String(c.name ?? ""),
      parent_id: str(c.parent_id),
      is_visible: c.is_visible !== false,
    })),
    products,
  };
}

export async function v4StoreExtras(db: V4Db, botId: string): Promise<V4Extras> {
  const rows = await db.call("store_extras", { p_bot_id: botId });
  return extrasOf(rows[0]?.store_extras);
}

const major = (minor: number) => Math.round(minor) / 100;
const inStockRow = (r: V4StoreRow) => r.physical === false || !r.trackStock || (r.onHand ?? 0) > 0;

function langsOf(rows: V4StoreRow[]): Locale[] {
  const set = new Set<Locale>();
  for (const r of rows)
    for (const f of r.files) if (f.lang && LOCALES.has(f.lang as Locale)) set.add(f.lang as Locale);
  return [...set];
}

/** Набор v4 → блок витрины: состав, выгода против цены по отдельности, можно ли собрать. */
function bundleOf(b: NonNullable<V4ProductExtra["bundle"]>, priceMinor: number): StoreBundle {
  const separate = b.partsMinor != null && b.partsMinor > priceMinor ? b.partsMinor : null;
  return {
    parts: b.items.map((i) => ({ name: i.title, variantName: i.variantLabel, qty: i.qty })),
    saving: separate == null ? null : major(separate - priceMinor),
    separateTotal: separate == null ? null : major(separate),
    available: b.items.length > 0 && b.items.every((i) => i.active),
    capacity: b.onHand,
  };
}

/**
 * Строки v4 → карточки витрины: верхний товар с вариантами; клубы и цифровое без
 * файла — нет; товар только из скрытых разделов — нет (как productOnStorefront v3).
 */
export function v4StoreProducts(
  rows: V4StoreRow[],
  botId: string,
  extras: V4Extras = NO_EXTRAS,
): StoreProduct[] {
  const variants = new Map<string, V4StoreRow[]>();
  for (const r of rows)
    if (r.parentId) variants.set(r.parentId, [...(variants.get(r.parentId) ?? []), r]);
  const known = new Set(extras.categories.map((c) => c.id));
  const visible = visibleCategoryIds(extras.categories);
  const priceOf = (r: V4StoreRow) => extras.products.get(r.id)?.offer?.priceMinor ?? r.priceMinor;
  const out: StoreProduct[] = [];
  for (const p of rows) {
    if (p.parentId || p.kind !== "file") continue;
    const x = extras.products.get(p.id);
    if (!productOnStorefront(x?.categoryIds ?? [], known, visible)) continue;
    const vs = variants.get(p.id) ?? [];
    const own = [p, ...vs];
    if (!p.physical && !own.some((r) => r.files.length > 0)) continue;
    const min = vs.length ? vs.reduce((a, b) => (priceOf(b) < priceOf(a) ? b : a)) : null;
    const shown = min ?? p;
    const offerRow = extras.products.get(shown.id)?.offer ?? x?.offer ?? null;
    const bundle = x?.bundle ? bundleOf(x.bundle, priceOf(p)) : null;
    const inStock =
      (vs.length ? vs.some(inStockRow) : inStockRow(p)) &&
      (!bundle || (bundle.available && bundle.capacity !== 0));
    out.push({
      id: p.id,
      name: p.title,
      description: p.description,
      price: major(priceOf(shown)),
      priceFrom: vs.length > 1 && new Set(vs.map(priceOf)).size > 1,
      currency: p.currency,
      images: p.photos.map((path) => imagePath(botId, path)),
      variants: vs.map((v) => {
        const o = extras.products.get(v.id)?.offer;
        return {
          id: v.id,
          name: v.variantLabel ?? v.title,
          price: major(priceOf(v)),
          currency: v.currency,
          oldPrice: o && o.listMinor > o.priceMinor ? major(o.listMinor) : null,
        };
      }),
      categoryIds: (x?.categoryIds ?? []).filter((id) => visible.has(id)),
      kind: p.physical ? "physical" : "digital",
      inStock,
      // Предзаказ — только когда купить из остатка нельзя; у набора предзаказа нет (как v3).
      preorder: !inStock && !bundle && x?.preorder ? { from: x.preorderFrom } : null,
      lowLeft: null,
      leadTimeDays: null,
      rating: x?.rating ?? null,
      languages: langsOf(own),
      offer:
        offerRow && offerRow.listMinor > offerRow.priceMinor
          ? {
              percent: offerRow.percent,
              oldPrice: major(offerRow.listMinor),
              endsAt: offerRow.endsAt,
              left: offerRow.left,
              tz: offerRow.tz,
            }
          : null,
      bundle,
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

/** Каталог v4 с фильтрами витрины: раздел с подразделами, акции, наборы, цена, наличие. */
export function v4CatalogList(
  rows: V4StoreRow[],
  botId: string,
  opts: V4CatalogQuery,
  extras: V4Extras = NO_EXTRAS,
): { items: StoreProduct[]; languages: Locale[] } {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const all = v4StoreProducts(rows, botId, extras);
  const wanted = opts.categoryId
    ? categorySubtree(extras.categories, opts.categoryId, visibleCategoryIds(extras.categories))
    : null;
  const price = priceRange(opts.minPrice, opts.maxPrice);
  const listed = all.filter(
    (p) =>
      (!wanted || p.categoryIds.some((id) => wanted.has(id))) &&
      (!opts.sale || p.offer !== null || p.variants.some((v) => v.oldPrice !== null)) &&
      (!opts.bundles || p.bundle !== null) &&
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
  return v4StoreRows(postgrestV4Db(ctx.db), ctx.tenant.id);
}

/** Каталог v4 и всё вокруг него (154) одним заходом. */
export async function v4Store(
  ctx: TenantContext,
): Promise<{ rows: V4StoreRow[]; extras: V4Extras }> {
  const { postgrestV4Db } = await import("@/v4/core/db");
  const db = postgrestV4Db(ctx.db);
  const [rows, extras] = await Promise.all([
    v4StoreRows(db, ctx.tenant.id),
    v4StoreExtras(db, ctx.tenant.id),
  ]);
  return { rows, extras };
}

/** «С этим берут» v4 (064): пары товаров из корзины, без самих товаров корзины. */
export function v4Upsell(
  rows: V4StoreRow[],
  botId: string,
  extras: V4Extras,
  cartIds: readonly string[],
  max: number,
): StoreProduct[] {
  const inCart = new Set(cartIds);
  const cards = new Map(v4StoreProducts(rows, botId, extras).map((p) => [p.id, p]));
  const out: StoreProduct[] = [];
  for (const id of cartIds)
    for (const pid of extras.products.get(id)?.pairs ?? []) {
      const card = cards.get(pid);
      if (!card || inCart.has(pid) || out.some((p) => p.id === pid)) continue;
      if (!card.inStock && !card.preorder) continue;
      out.push(card);
      if (out.length >= max) return out;
    }
  return out;
}

/**
 * Оценки товара магазина v4 на его странице (124, 154). Оценку ставит только
 * получивший заказ — каждая подтверждённая; фото и ответов продавца в v4 нет,
 * поэтому фильтр «с фото» пуст. Имя — первое слово и первая буква второго.
 */
export async function v4ReviewsPage(
  db: V4Db,
  botId: string,
  productId: string,
  filter: { rating?: number; withPhoto?: boolean; offset?: number; limit?: number },
): Promise<{ items: PublicReview[]; hasMore: boolean }> {
  if (filter.withPhoto) return { items: [], hasMore: false };
  const limit = Math.min(Math.max(1, filter.limit ?? 10), 50);
  const rows = await db.call("store_reviews", {
    p_bot_id: botId,
    p_product_id: productId,
    p_rating: filter.rating ?? null,
    p_offset: Math.max(0, filter.offset ?? 0),
    p_limit: limit,
  });
  const list = Array.isArray(rows[0]?.store_reviews)
    ? (rows[0]!.store_reviews as Record<string, unknown>[])
    : [];
  const items = list.slice(0, limit).map((r) => {
    const [first, ...rest] = String(r.buyer ?? "")
      .trim()
      .split(/\s+/);
    const comment = typeof r.comment === "string" ? r.comment.trim() : "";
    return {
      id: String(r.id),
      rating: Number(r.rating),
      comment: comment || null,
      createdAt: String(r.created_at ?? ""),
      buyer: publicBuyerName(first, rest.join(" ")),
      photos: [],
      reply: null,
      confirmed: true,
    };
  });
  return { items, hasMore: list.length > limit };
}
