import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { storeCatalogPage } from "@/core/storefront/catalog";
import { setProductActive } from "./admin";
import {
  CATALOG_CACHE,
  CATALOG_REV_KEY,
  cachedActiveCatalog,
  resetCatalogCacheForTests,
} from "./active-cache";
import type { Product } from "./catalog";

/**
 * Кеш активного каталога (core/catalog/active-cache): витрина не читает весь
 * каталог тяжёлым запросом на каждую страницу, но правка товара видна сразу.
 */
const BOT = "00000000-0000-0000-0000-000000000001";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let clock = 1_000_000;
const saved = { ...CATALOG_CACHE };
beforeEach(() => {
  clock = 1_000_000;
  CATALOG_CACHE.enabled = true;
  CATALOG_CACHE.now = () => clock;
});
afterEach(() => {
  Object.assign(CATALOG_CACHE, saved);
  resetCatalogCacheForTests();
});

function shop(count: number) {
  const db = fakeDb({ maxRows: 1000 });
  db.tables.products = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return {
      id: id(n),
      bot_id: BOT,
      name: `Товар ${String(n).padStart(4, "0")}`,
      description: "",
      price: 1000 + n,
      currency: "KZT",
      country_prices: {},
      is_active: true,
      sort_order: n,
      fulfillment_kind: "physical",
      stock_quantity: null,
      category_ids: [],
      rating_count: 0,
      rating_avg: null,
      created_at: new Date(Date.UTC(2026, 0, 1) + n * 3_600_000).toISOString(),
      product_images: [],
      product_variants: [],
      product_material_files: [],
    };
  });
  db.tables.categories = [];
  db.tables.app_settings = [];
  const reads = { products: 0 };
  const from = db.from;
  db.from = (table: string) => {
    if (table === "products") reads.products++;
    return from(table);
  };
  const ctx = { tenant: { id: BOT, modules: {}, settings: {} }, db } as unknown as TenantContext;
  return { ctx, db, reads };
}

const names = async (ctx: TenantContext) =>
  (await storeCatalogPage(ctx, { limit: 100 })).items.map((p) => p.name);

describe("кеш активного каталога витрины", () => {
  it("вторая страница в течение 30 с не читает каталог заново", async () => {
    const { ctx, reads } = shop(5);
    expect(await names(ctx)).toHaveLength(5);
    const after = reads.products;
    clock += 29_000;
    expect(await names(ctx)).toHaveLength(5);
    expect(reads.products).toBe(after);
  });

  it("через 30 с каталог читается из базы снова", async () => {
    const { ctx, db, reads } = shop(3);
    await names(ctx);
    const after = reads.products;
    (db.tables.products![0] as Record<string, unknown>).name = "Переименован";
    clock += 30_000;
    expect(await names(ctx)).toContain("Переименован");
    expect(reads.products).toBeGreaterThan(after);
  });

  it("снятый с продажи товар пропадает сразу и меняет версию каталога", async () => {
    const { ctx, db } = shop(3);
    expect(await names(ctx)).toHaveLength(3);
    await setProductActive(ctx, id(2), false);
    expect(await names(ctx)).toEqual(["Товар 0001", "Товар 0003"]);
    const rev = db.tables.app_settings!.find((r) => r.key === CATALOG_REV_KEY);
    expect(rev?.value).toBeTruthy();
  });

  it("версия, записанная другим экземпляром, заставляет перечитать каталог", async () => {
    const { ctx, db } = shop(2);
    await names(ctx);
    (db.tables.products![1] as Record<string, unknown>).is_active = false;
    db.tables.app_settings!.push({ bot_id: BOT, key: CATALOG_REV_KEY, value: "другой" });
    expect(await names(ctx)).toEqual(["Товар 0001"]);
  });

  it("не прочиталась версия — кеш не используется, каталог читается каждый раз", async () => {
    const { ctx, db, reads } = shop(2);
    const from = db.from;
    db.from = (table: string) => {
      if (table === "app_settings") throw new Error("база недоступна");
      return from(table);
    };
    await cachedActiveCatalog(ctx, "catalog", async () => []);
    let loads = 0;
    const load = async () => (loads++, [] as Product[]);
    await cachedActiveCatalog(ctx, "catalog", load);
    await cachedActiveCatalog(ctx, "catalog", load);
    expect(loads).toBe(2);
    expect(reads.products).toBe(0);
  });

  it("правка полученных строк не портит кеш", async () => {
    const { ctx } = shop(1);
    const row = { id: id(1), name: "Исходное", product_variants: [] } as unknown as Product;
    const first = await cachedActiveCatalog(ctx, "catalog", async () => [row]);
    first[0]!.name = "Испорчено";
    const second = await cachedActiveCatalog(ctx, "catalog", async () => []);
    expect(second[0]!.name).toBe("Исходное");
  });

  it("неудачное чтение не кешируется", async () => {
    const { ctx } = shop(1);
    await expect(
      cachedActiveCatalog(ctx, "catalog", async () => {
        throw new Error("таймаут");
      }),
    ).rejects.toThrow("таймаут");
    const rows = await cachedActiveCatalog(ctx, "catalog", async () => [
      { id: id(1) } as unknown as Product,
    ]);
    expect(rows).toHaveLength(1);
  });

  it("одновременные промахи ждут одно чтение", async () => {
    const { ctx } = shop(1);
    let loads = 0;
    const load = async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 5));
      return [{ id: id(1) } as unknown as Product];
    };
    const [a, b] = await Promise.all([
      cachedActiveCatalog(ctx, "catalog", load),
      cachedActiveCatalog(ctx, "catalog", load),
    ]);
    expect(loads).toBe(1);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
  });

  it("сортировки кешируются отдельно", async () => {
    const { ctx } = shop(3);
    const byNew = (await storeCatalogPage(ctx, { sort: "new", limit: 10 })).items.map(
      (p) => p.name,
    );
    const byCatalog = await names(ctx);
    expect(byNew).toEqual(["Товар 0003", "Товар 0002", "Товар 0001"]);
    expect(byCatalog).toEqual(["Товар 0001", "Товар 0002", "Товар 0003"]);
  });

  it("каталог больше предела в памяти не держится, витрина читает базу порциями", async () => {
    CATALOG_CACHE.maxRows = 4;
    const { ctx, reads } = shop(6);
    expect(await names(ctx)).toHaveLength(6);
    const after = reads.products;
    const page = await storeCatalogPage(ctx, { limit: 2 });
    expect(page.items.map((p) => p.name)).toEqual(["Товар 0001", "Товар 0002"]);
    expect(page.hasMore).toBe(true);
    expect(reads.products).toBeGreaterThan(after);
  });
});
