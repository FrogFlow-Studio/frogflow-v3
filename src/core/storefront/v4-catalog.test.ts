import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { imagePath } from "@/core/catalog/image-url";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { handleV4Api, v4OrderQuery } from "@/core/api/public-api-v4";
import { v4BuyerIdOf } from "@/app/storefront/course.server";
import { v4CatalogList, v4ProductFiles, v4StoreProducts, v4StoreRows } from "./v4-catalog";

/**
 * Решение Якова 06.12: после перехода всё, что добавлено через v4, работает
 * везде. Витрина и публичный API магазина v4 читают каталог v4 (081):
 * товар из панели v4 виден, цена и фото — из v4, варианты, остаток, языки файлов.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000013b1";
let pg: PGlite;
const ids = {} as Record<"guide" | "empty" | "cup" | "course" | "old", string>;

async function product(title: string, price: number, extra = "") {
  const r = await pg.query<{ id: string }>(
    `insert into v4.products (bot_id, title, kind, base_price_minor${extra ? ", " + extra.split("=")[0] : ""})
     values ($1, $2, 'file', $3${extra ? ", " + extra.split("=")[1] : ""}) returning id`,
    [A, title, price],
  );
  return r.rows[0]!.id;
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  ids.guide = await product("Гайд по рисованию", 500000);
  ids.empty = await product("Без файла", 100000);
  ids.cup = await product("Кружка", 300000, "physical=true");
  ids.course = await product("Курс", 900000);
  ids.old = await product("Снятый", 100000);
  await pg.query("update v4.products set track_stock = true where id = $1", [ids.cup]);
  await pg.query("update v4.products set status = 'archived', archived_at = now() where id = $1", [
    ids.old,
  ]);
  await pg.query(
    "update v4.products set photo_paths = array[$2 || '/p1.jpg'], description = 'Пошагово', keywords = array['акварель'] where id = $1",
    [ids.guide, A],
  );
  for (const [pid, lang, name] of [
    [ids.guide, "ru", "guide-ru.pdf"],
    [ids.guide, "kk", "guide-kk.pdf"],
    [ids.old, "ru", "old.pdf"],
  ] as const)
    await pg.query(
      "insert into v4.product_files (bot_id, product_id, language, storage_path, file_name) values ($1, $2, $3, $4, $5)",
      [A, pid, lang, `${A}/${name}`, name],
    );
  // Варианты курса: базовый и с проверкой ДЗ, у каждого свой файл.
  for (const [label, price] of [
    ["Базовый", 900000],
    ["С проверкой", 1500000],
  ] as const) {
    const v = (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, parent_id, title, variant_label, kind, base_price_minor)
         values ($1, $2, 'Курс', $3, 'file', $4) returning id`,
        [A, ids.course, label, price],
      )
    ).rows[0]!.id;
    await pg.query(
      "insert into v4.product_files (bot_id, product_id, language, storage_path, file_name) values ($1, $2, 'ru', $3, 'c.pdf')",
      [A, v, `${A}/${v}.pdf`],
    );
  }
}, 60_000);
afterAll(async () => pg.close());

const rows = () => v4StoreRows(pgliteV4(pg, { botId: A }), A);

describe("витрина магазина v4 — каталог v4", () => {
  it("товар из панели v4 виден с ценой, фото и языками; без файла и снятый — нет", async () => {
    const items = v4StoreProducts(await rows(), A);
    const names = items.map((p) => p.name);
    expect(names).toContain("Гайд по рисованию");
    expect(names).toContain("Кружка");
    expect(names).not.toContain("Без файла");
    expect(names).not.toContain("Снятый");
    const guide = items.find((p) => p.id === ids.guide)!;
    expect(guide.price).toBe(5000);
    expect(guide.currency).toBe("KZT");
    expect(guide.images).toEqual([imagePath(A, `${A}/p1.jpg`)]);
    expect(guide.languages.sort()).toEqual(["kk", "ru"]);
    expect(guide.kind).toBe("digital");
  });

  it("варианты: цена «от» по меньшему; физический без остатка — нет в наличии", async () => {
    const items = v4StoreProducts(await rows(), A);
    const course = items.find((p) => p.id === ids.course)!;
    expect(course.variants.map((v) => v.name)).toEqual(["Базовый", "С проверкой"]);
    expect(course.price).toBe(9000);
    expect(course.priceFrom).toBe(true);
    const cup = items.find((p) => p.id === ids.cup)!;
    expect(cup.kind).toBe("physical");
    expect(cup.inStock).toBe(false);
  });

  it("поиск по названию и меткам, в наличии, цена, сортировка; категорий в v4 нет", async () => {
    const r = await rows();
    expect(v4CatalogList(r, A, { q: "акварель" }).items.map((p) => p.id)).toEqual([ids.guide]);
    expect(v4CatalogList(r, A, { inStock: true }).items.map((p) => p.id)).not.toContain(ids.cup);
    expect(
      v4CatalogList(r, A, { maxPrice: 5000 })
        .items.map((p) => p.id)
        .sort(),
    ).toEqual([ids.guide, ids.cup].sort());
    expect(v4CatalogList(r, A, { sort: "price" }).items[0]!.price).toBe(3000);
    expect(v4CatalogList(r, A, { categoryId: "x" }).items).toEqual([]);
    expect(v4CatalogList(r, A, {}).languages).toEqual(["ru", "kk"]);
  });

  it("файлы на странице товара — имя и язык, без ключей хранилища", async () => {
    const files = v4ProductFiles(await rows(), ids.guide);
    expect(files).toEqual([
      { name: "guide-kk.pdf", lang: "kk" },
      { name: "guide-ru.pdf", lang: "ru" },
    ]);
  });
});

describe("публичный API магазина v4", () => {
  it("товары и варианты из v4; неизвестный путь — честный отказ 409, PATCH без ключа записи — 403", async () => {
    const db = pgliteV4(pg, { botId: A });
    const url = new URL("https://x/api/v1/products");
    const r = await handleV4Api(db, A, "GET", ["products"], url);
    expect(r.status).toBe(200);
    const list = (r.body as { products: { id: string; parent_id: string | null; price: number }[] })
      .products;
    expect(list.find((p) => p.id === ids.guide)?.price).toBe(5000);
    expect(list.filter((p) => p.parent_id === ids.course)).toHaveLength(2);
    expect(list.find((p) => p.id === ids.old)).toBeUndefined();
    expect((await handleV4Api(db, A, "GET", ["customers", "x"], url)).status).toBe(409);
    expect((await handleV4Api(db, A, "PATCH", ["products", ids.guide], url)).status).toBe(403);
  });

  it("заказы v4 постранично; разбор запроса", async () => {
    const db = pgliteV4(pg, { botId: A });
    const r = await handleV4Api(
      db,
      A,
      "GET",
      ["orders"],
      new URL("https://x/api/v1/orders?limit=5"),
    );
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ orders: [], next_after: null });
    expect(v4OrderQuery(new URL("https://x/?status=bad"))).toBeNull();
    expect(v4OrderQuery(new URL("https://x/?limit=500"))).toBeNull();
    const id = "11111111-2222-4333-8444-555555555555";
    expect(v4OrderQuery(new URL(`https://x/?after=2026-12-01T10:00:00Z_${id}`))?.after).toEqual({
      at: "2026-12-01T10:00:00Z",
      id,
    });
  });
});

describe("старая ссылка на курс → кабинет v4", () => {
  it("id покупателя v4 тот же, что заводит перенос (md5 ключа)", async () => {
    const sql = (
      await pg.query<{ id: string }>("select md5('v4buyer:' || $1 || ':' || $2)::uuid::text id", [
        A,
        "tg_555",
      ])
    ).rows[0]!.id;
    expect(v4BuyerIdOf(A, "tg_555")).toBe(sql);
  });
});
