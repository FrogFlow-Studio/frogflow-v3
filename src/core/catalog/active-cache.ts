/**
 * Кеш активного каталога магазина: все активные товары с фото, вариантами и
 * файлами (PRODUCT_SELECT) в порядке одной из сортировок витрины.
 *
 * Без него каждая страница витрины, блоки главной («Новинки», «Хиты»,
 * «Наборы»), «Похожие», маркетплейс и страница автора заново читали из базы
 * весь каталог тяжёлым вложенным запросом: 16,8 тыс. вызовов по ~42 мс за
 * 18 дней, самый дорогой запрос базы. Теперь каталог живёт в памяти
 * экземпляра функции не дольше `ttlMs` и сбрасывается при правке товара:
 * - в этом экземпляре — сразу (`noteCatalogChanged` → `forgetCatalog`);
 * - в остальных — по версии каталога в `app_settings` (ключ `catalog_rev`):
 *   её меняет каждая правка товара через админку, импорт, таблицу, API, а
 *   чтение сверяет версию с той, под которой каталог закеширован.
 * Правку мимо нас (прежняя платформа, списание остатка при заказе в другом
 * экземпляре) витрина увидит не позже `ttlMs` — так же, как уже работает
 * минутный кеш страниц (storefront/ttl-cache). Остатки и цены при оформлении
 * заказа проверяются отдельно, кеш влияет только на показ.
 *
 * Не удалось прочитать версию — кеш не используется вовсе (читаем базу, как
 * раньше). Неудачное чтение каталога не кешируется, одновременные промахи
 * ждут один запрос. Каждый вызов получает свою копию строк: вызывающие код
 * дописывает в товары файлы вариантов.
 */
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Product } from "./catalog";

export const CATALOG_CACHE = {
  enabled: true,
  ttlMs: 30_000,
  /** Каталог больше этого не держим в памяти: читаем базу каждый раз, как раньше. */
  maxRows: 2_000,
  /** Сколько каталогов (магазин × сортировка) держит один экземпляр. */
  maxEntries: 400,
  now: () => Date.now(),
};

/** Ключ версии каталога в app_settings клиента. */
export const CATALOG_REV_KEY = "catalog_rev";

type Entry = { at: number; rev: string; rows: Promise<Product[]> };

/** `${tenantId}|${sort}` → запись. */
const entries = new Map<string, Entry>();
/** Магазины, чей каталог больше `maxRows`: их витрина читает базу порциями, как раньше. */
const tooBig = new Set<string>();

/** Каталог магазина оказался слишком большим для кеша (до правки товара или сброса). */
export function catalogTooBigToCache(tenantId: string): boolean {
  return CATALOG_CACHE.enabled && tooBig.has(tenantId);
}

async function readRev(ctx: TenantContext): Promise<string | null> {
  try {
    const { data, error } = await ctx.db
      .from("app_settings")
      .select("value")
      .eq("key", CATALOG_REV_KEY)
      .maybeSingle();
    if (error) return null;
    return (data as { value: string | null } | null)?.value ?? "";
  } catch {
    return null;
  }
}

function copy(rows: Product[]): Product[] {
  return structuredClone(rows);
}

/**
 * Активный каталог в порядке `sort`: из кеша, если запись моложе `ttlMs` и
 * снята при той же версии каталога, иначе — `load()` из базы.
 */
export async function cachedActiveCatalog(
  ctx: TenantContext,
  sort: string,
  load: () => Promise<Product[]>,
): Promise<Product[]> {
  if (!CATALOG_CACHE.enabled) return load();
  const rev = await readRev(ctx);
  if (rev === null) return load();
  const key = `${ctx.tenant.id}|${sort}`;
  const now = CATALOG_CACHE.now();
  const hit = entries.get(key);
  if (hit && hit.rev === rev && now - hit.at < CATALOG_CACHE.ttlMs) return copy(await hit.rows);
  if (entries.size >= CATALOG_CACHE.maxEntries && !entries.has(key)) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  const entry: Entry = { at: now, rev, rows: load() };
  entries.delete(key);
  entries.set(key, entry);
  let rows: Product[];
  try {
    rows = await entry.rows;
  } catch (e) {
    if (entries.get(key) === entry) entries.delete(key);
    throw e;
  }
  if (rows.length > CATALOG_CACHE.maxRows) {
    tooBig.add(ctx.tenant.id);
    if (entries.get(key) === entry) entries.delete(key);
  }
  return copy(rows);
}

/** Забыть каталог магазина в этом экземпляре. */
export function forgetCatalog(tenantId: string): void {
  tooBig.delete(tenantId);
  for (const key of [...entries.keys()]) if (key.startsWith(`${tenantId}|`)) entries.delete(key);
}

/** Новая версия каталога: время и случайный хвост, чтобы два экземпляра не совпали. */
export function nextCatalogRev(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Каталог магазина изменился: забыть его здесь и сменить версию для остальных
 * экземпляров. Сбой записи версии уходит в Sentry и не срывает правку —
 * остальные увидят её не позже `ttlMs`.
 */
export async function noteCatalogChanged(ctx: TenantContext): Promise<void> {
  forgetCatalog(ctx.tenant.id);
  if (!CATALOG_CACHE.enabled) return;
  const { trySetSetting } = await import("@/core/settings/settings");
  await trySetSetting(ctx, CATALOG_REV_KEY, nextCatalogRev());
}

export function resetCatalogCacheForTests(): void {
  entries.clear();
  tooBig.clear();
}

/**
 * Обёртка для правки каталога: после неё (удачной или нет — часть строк могла
 * уже записаться) каталог магазина сбрасывается (`noteCatalogChanged`).
 */
export function changesCatalog<A extends [TenantContext, ...unknown[]], R>(
  fn: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } finally {
      await noteCatalogChanged(args[0]);
    }
  };
}
