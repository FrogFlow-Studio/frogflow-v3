import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { pgliteV4, v4Db } from "@/v4/test/pg";

/**
 * Каталог v4 файлом и из Google Таблицы (152, вопрос 18). Разбор и правила —
 * код v3; здесь проверяется запись в v4: создание, правка по артикулу и
 * названию, остаток через инвентаризацию без двойного движения при повторе,
 * чужая валюта, сертификат не трогается, таблица не затирает ручную правку и
 * не создаёт заново удалённое.
 */
const settings = new Map<string, string>();
const skuPatches: Array<Record<string, string>> = [];
vi.mock("@/core/settings/settings", () => ({
  getSetting: async (_ctx: unknown, key: string) => settings.get(key) ?? null,
  trySetSetting: async (_ctx: unknown, key: string, value: string) => {
    settings.set(key, value);
    return true;
  },
}));
vi.mock("@/core/tenant/resolve.server", () => ({
  patchTenantSettings: async (_id: string, patch: { catalog_skus?: Record<string, string> }) => {
    if (patch.catalog_skus) skuPatches.push(patch.catalog_skus);
  },
}));
vi.mock("@/core/catalog/import-photo.server", () => ({
  storeImportPhoto: async (ctx: TenantContext, url: string) =>
    url.includes("bad")
      ? { ok: false, reason: "не скачалось" }
      : { ok: true, key: `${ctx.tenant.id}/import/${url.length}.jpg` },
}));

const { applyV4Import, previewV4Import, syncV4FromCsv, v4CatalogIndex, v4ProductsCsv } =
  await import("./v4-import.server");

const A = "aaaaaaaa-0000-4000-8000-00000000a152";
const B = "bbbbbbbb-0000-4000-8000-00000000b152";
let pg: PGlite;
const ctxOf = (id: string, skus: Record<string, string> = {}) =>
  ({ tenant: { id, settings: { catalog_skus: skus } } }) as unknown as TenantContext;
const db = (id: string) => pgliteV4(pg, { botId: id });
const index = async (id: string) => (await v4CatalogIndex(db(id), id)).products;
const byTitle = async (id: string, title: string) =>
  (await index(id)).find((p) => p.title === title)!;

beforeAll(async () => {
  pg = await v4Db();
  for (const id of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [id]);
}, 60_000);
afterAll(async () => pg?.close());
beforeEach(() => {
  settings.clear();
  skuPatches.length = 0;
});

describe("каталог v4 файлом", () => {
  it("предпросмотр ничего не пишет и называет колонки, которых у v4 нет", async () => {
    const csv = "Название;Цена;Категория;Порядок\nТорт;1500;Десерты;1\n";
    const p = await previewV4Import(ctxOf(A), csv, 1000, db(A));
    expect(p.create).toBe(1);
    expect(p.update).toBe(0);
    expect(p.warnings[0]!.message).not.toContain("«Категория»");
    expect(p.warnings[0]!.message).toContain("«Порядок»");
    expect(p.newCategories).toEqual(["Десерты"]);
    expect(await index(A)).toEqual([]);
  });

  it("категория по названию: недостающая создаётся один раз, товар в ней (153)", async () => {
    const C = "dddddddd-0000-4000-8000-00000000d152";
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [C]);
    const r = await applyV4Import(
      ctxOf(C),
      "Название;Цена;Категория\nТорт;1500;Десерты\nЭклер;500;десерты\nСвеча;900;\n",
      "admin:1",
      db(C),
    );
    expect(r).toMatchObject({ created: 3, categoriesCreated: 1, errors: [] });
    const cats = await pg.query<{ id: string; name: string }>(
      "select id, name from v4.categories where bot_id = $1",
      [C],
    );
    expect(cats.rows.map((c) => c.name)).toEqual(["Десерты"]);
    const all = await index(C);
    expect(all.find((p) => p.title === "Эклер")!.categoryIds).toEqual([cats.rows[0]!.id]);
    expect(all.find((p) => p.title === "Свеча")!.categoryIds).toEqual([]);
    // Выгрузка отдаёт категорию — загрузка обратно ничего не меняет.
    const { csv } = await v4ProductsCsv(db(C), C);
    expect(csv).toContain("Десерты");
    await applyV4Import(ctxOf(C), csv, "admin:1", db(C));
    expect(await index(C)).toEqual(all);
  });

  it("создаёт, потом правит по артикулу; остаток — инвентаризацией, повтор файла склад не двигает", async () => {
    const csv =
      "Название;Цена;Описание;Ключевые слова;Остаток;Артикул;Фото\n" +
      "Торт «Мёд»;1 500,50;Медовый;мёд, торт, Мёд;7;M-1;https://x.test/a.jpg\n" +
      "Свеча;900;;;;;https://x.test/bad.jpg\n";
    const r = await applyV4Import(ctxOf(A), csv, "admin:1", db(A));
    expect(r.errors).toEqual([]);
    expect(r).toMatchObject({ created: 2, updated: 0, photosAdded: 1 });
    expect(r.warnings.some((w) => w.includes("фото") && w.includes("bad"))).toBe(true);
    const cake = await byTitle(A, "Торт «Мёд»");
    expect(cake).toMatchObject({
      priceMinor: 150050,
      description: "Медовый",
      keywords: "мёд, торт",
      trackStock: true,
      physical: true,
      onHand: 7,
      photos: 1,
      status: "active",
    });
    expect(skuPatches).toEqual([{ "m-1": cake.id }]);

    // Тот же файл ещё раз: ничего не задвоилось, склад тот же (ключ строки тот же).
    const again = await applyV4Import(ctxOf(A, { "m-1": cake.id }), csv, "admin:1", db(A));
    expect(again).toMatchObject({ created: 0, updated: 2 });
    expect((await index(A)).length).toBe(2);
    expect((await byTitle(A, "Торт «Мёд»")).onHand).toBe(7);
    const moves = await pg.query(
      "select count(*)::int n from v4.stock_moves where product_id = $1",
      [cake.id],
    );
    expect(moves.rows[0]).toEqual({ n: 1 });

    // По артикулу: новое название, остаток 3, скрыть.
    const r2 = await applyV4Import(
      ctxOf(A, { "m-1": cake.id }),
      "Название;Артикул;Остаток;В продаже\nМедовик;M-1;3;нет\n",
      "admin:1",
      db(A),
    );
    expect(r2).toMatchObject({ created: 0, updated: 1, errors: [] });
    const renamed = (await index(A)).find((p) => p.id === cake.id)!;
    expect(renamed).toMatchObject({
      title: "Медовик",
      onHand: 3,
      status: "archived",
      priceMinor: 150050,
    });
  });

  it("цена в чужой валюте: у нового товара — ошибка строки, у старого — своя цена в валюте", async () => {
    const r = await applyV4Import(
      ctxOf(B),
      "Название;Цена;Валюта\nКнига;500;RUB\nТетрадь;300;KZT\n",
      "admin:1",
      db(B),
    );
    expect(r.created).toBe(1);
    expect(r.errors.join()).toContain("укажите цену в KZT");
    const book = await pg.query(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Книга', 'file', 100000) returning id",
      [B],
    );
    const id = (book.rows[0] as { id: string }).id;
    const r2 = await applyV4Import(
      ctxOf(B),
      "Название;Цена;Валюта\nКнига;500;RUB\n",
      "admin:1",
      db(B),
    );
    expect(r2).toMatchObject({ updated: 1, errors: [] });
    const prices = await pg.query(
      "select currency, amount_minor::int a from v4.product_prices where product_id = $1",
      [id],
    );
    expect(prices.rows).toEqual([{ currency: "RUB", a: 50000 }]);
    expect((await index(B)).find((p) => p.id === id)!.priceMinor).toBe(100000);
  });

  it("сертификат файлом не меняется — строка с ошибкой, номинал прежний", async () => {
    const g = await pg.query(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Сертификат', 'gift', 500000) returning id",
      [B],
    );
    const r = await applyV4Import(ctxOf(B), "Название;Цена\nСертификат;1\n", "admin:1", db(B));
    expect(r.updated).toBe(0);
    expect(r.errors.join()).toContain("сертификат");
    const id = (g.rows[0] as { id: string }).id;
    expect((await index(B)).find((p) => p.id === id)!.priceMinor).toBe(500000);
  });
});

describe("выгрузка каталога v4", () => {
  it("выгрузил → загрузил обратно: всё находится по id, ничего не создаётся и не меняется", async () => {
    const before = await index(A);
    const { csv, count } = await v4ProductsCsv(db(A), A);
    expect(count).toBe(before.length);
    expect(csv.split("\r\n")[0]).toContain("Название");
    const p = await previewV4Import(ctxOf(A), csv, 1000, db(A));
    expect(p).toMatchObject({ create: 0, update: before.length, errors: [] });
    await applyV4Import(ctxOf(A), csv, "admin:1", db(A));
    expect(await index(A)).toEqual(before);
  });
});

describe("каталог v4 из Google Таблицы", () => {
  const cfg = {
    url: "https://docs.google.com/spreadsheets/d/x",
    hideMissing: true,
    overwriteManual: false,
  };
  const S = "cccccccc-0000-4000-8000-00000000c152";
  beforeAll(async () => {
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [S]);
  });

  it("ночью не затирает ручную правку, не создаёт удалённое и скрывает пропавшее по настройке", async () => {
    const first = "Название;Цена\nА;100\nБ;200\nВ;300\nГ;400\n";
    const r1 = await syncV4FromCsv(ctxOf(S), first, cfg, "interactive", db(S));
    expect(r1).toMatchObject({ ok: true, created: 4 });
    // Продавец сам поправил цену «А» в панели.
    await pg.query(
      "update v4.products set base_price_minor = 15000 where bot_id = $1 and title = 'А'",
      [S],
    );
    // Ночью в таблице «А» 120 и «Б» 250; «Г» пропала.
    const r2 = await syncV4FromCsv(
      ctxOf(S),
      "Название;Цена\nА;120\nБ;250\nВ;300\n",
      cfg,
      "nightly",
      db(S),
    );
    expect(r2).toMatchObject({ ok: true, updated: 1, kept: 1, hidden: 1, guard: false });
    expect((await byTitle(S, "А")).priceMinor).toBe(15000);
    expect((await byTitle(S, "Б")).priceMinor).toBe(25000);
    expect((await byTitle(S, "Г")).status).toBe("archived");
    // «Г» вернулась в таблицу — снова видна.
    const r3 = await syncV4FromCsv(
      ctxOf(S),
      "Название;Цена\nА;120\nБ;250\nВ;300\nГ;400\n",
      cfg,
      "nightly",
      db(S),
    );
    expect(r3).toMatchObject({ ok: true, restored: 1 });
    expect((await byTitle(S, "Г")).status).toBe("active");
  });

  it("ночью товар, добавленный вручную, не трогает, а «Название» без строк — отказ", async () => {
    await pg.query(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Ручной', 'file', 100)",
      [S],
    );
    const r = await syncV4FromCsv(ctxOf(S), "Название;Цена\nРучной;999\n", cfg, "nightly", db(S));
    expect(r).toMatchObject({ ok: true, needsReview: 1, updated: 0 });
    expect((await byTitle(S, "Ручной")).priceMinor).toBe(100);
    expect(await syncV4FromCsv(ctxOf(S), "Название;Цена\n", cfg, "nightly", db(S))).toEqual({
      ok: false,
      reason: "empty",
    });
  });
});
