import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { imagePath } from "@/core/catalog/image-url";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { handleV4Api, v4OrderQuery } from "@/core/api/public-api-v4";
import { v4BuyerIdOf } from "@/app/storefront/course.server";
import {
  v4CatalogList,
  v4ProductFiles,
  v4StoreExtras,
  v4StoreProducts,
  v4ReviewsPage,
  v4StoreRows,
  v4Upsell,
} from "./v4-catalog";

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

  it("поиск по названию и меткам, в наличии, цена, сортировка; без разделов — фильтр раздела пуст", async () => {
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

/**
 * Вопрос 3 (13.12): Mini App и сайт магазина v4 — как в v3. Разделы (153),
 * акция (132), оценки (124), набор (122), предзаказ (106) и «С этим берут» (064)
 * приходят из v4.store_extras (154).
 */
describe("витрина v4 — разделы, акции, наборы, оценки, предзаказ", () => {
  const B = "aaaaaaaa-0000-4000-8000-0000000013b2";
  const p = {} as Record<"tea" | "mug" | "set" | "hidden" | "pre", string>;
  const cat = {} as Record<"drinks" | "hot" | "secret", string>;
  const add = async (title: string, price: number) =>
    (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, $2, 'file', $3, true) returning id",
        [B, title, price],
      )
    ).rows[0]!.id;
  const addCat = async (name: string, parent: string | null, visible = true) =>
    (
      await pg.query<{ id: string }>(
        "insert into v4.categories (bot_id, name, parent_id, is_visible) values ($1, $2, $3, $4) returning id",
        [B, name, parent, visible],
      )
    ).rows[0]!.id;
  const load = async () => {
    const db = pgliteV4(pg, { botId: B });
    return { r: await v4StoreRows(db, B), x: await v4StoreExtras(db, B) };
  };

  beforeAll(async () => {
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [B]);
    p.tea = await add("Чай", 200000);
    p.mug = await add("Кружка", 300000);
    p.set = await add("Набор чай+кружка", 400000);
    p.hidden = await add("Секретный", 100000);
    p.pre = await add("Самовар", 900000);
    cat.drinks = await addCat("Напитки", null);
    cat.hot = await addCat("Горячие", cat.drinks);
    cat.secret = await addCat("Скрытый", null, false);
    await pg.query("update v4.products set category_ids = array[$2::uuid] where id = $1", [
      p.tea,
      cat.hot,
    ]);
    await pg.query("update v4.products set category_ids = array[$2::uuid] where id = $1", [
      p.hidden,
      cat.secret,
    ]);
    await pg.query(
      "update v4.products set track_stock = true, preorder = true, preorder_from = '2027-01-10' where id = $1",
      [p.pre],
    );
    await pg.query(
      "insert into v4.limited_offers (bot_id, product_id, percent, ends_at, created_by) values ($1, $2, 25, now() + interval '2 days', 'test')",
      [B, p.mug],
    );
    const buyer = (
      await pg.query<{ id: string }>(
        "insert into v4.buyers (bot_id, name) values ($1, 'Айгерим Сапарова') returning id",
        [B],
      )
    ).rows[0]!.id;
    await pg.query(
      "insert into v4.reviews (bot_id, buyer_id, product_id, rating) values ($1, $2, $3, 4)",
      [B, buyer, p.tea],
    );
    const bundle = (
      await pg.query<{ id: string }>(
        "insert into v4.bundles (bot_id, title, price_minor, currency, product_id) values ($1, 'Набор', 400000, 'KZT', $2) returning id",
        [B, p.set],
      )
    ).rows[0]!.id;
    for (const pid of [p.tea, p.mug])
      await pg.query(
        "insert into v4.bundle_items (bot_id, bundle_id, product_id, qty) values ($1, $2, $3, 1)",
        [B, bundle, pid],
      );
    await pg.query(
      "insert into v4.product_links (bot_id, product_id, related_id, position, created_by) values ($1, $2, $3, 1, 'test'), ($1, $2, $4, 2, 'test')",
      [B, p.tea, p.mug, p.hidden],
    );
  });

  it("скрытый раздел прячет свой товар; раздел — с подразделами", async () => {
    const { r, x } = await load();
    const names = v4StoreProducts(r, B, x).map((c) => c.name);
    expect(names).not.toContain("Секретный");
    expect(x.categories.map((c) => c.name).sort()).toEqual(["Горячие", "Напитки", "Скрытый"]);
    expect(v4CatalogList(r, B, { categoryId: cat.drinks }, x).items.map((c) => c.id)).toEqual([
      p.tea,
    ]);
    expect(v4CatalogList(r, B, { categoryId: cat.secret }, x).items).toEqual([]);
  });

  it("акция: цена со скидкой (как в заказе), прежняя цена и фильтр «Со скидкой»", async () => {
    const { r, x } = await load();
    const mug = v4StoreProducts(r, B, x).find((c) => c.id === p.mug)!;
    expect(mug.price).toBe(2250);
    expect(mug.offer).toMatchObject({ percent: 25, oldPrice: 3000, left: null });
    const [{ price_minor }] = (
      await pg.query<{ price_minor: string }>(
        "select v4.price_minor($1, $2, 'KZT') as price_minor",
        [B, p.mug],
      )
    ).rows as [{ price_minor: string }];
    expect(mug.price * 100).toBe(Number(price_minor));
    expect(v4CatalogList(r, B, { sale: true }, x).items.map((c) => c.id)).toEqual([p.mug]);
  });

  it("набор: состав, выгода против цены по отдельности, фильтр «Наборы»", async () => {
    const { r, x } = await load();
    const set = v4StoreProducts(r, B, x).find((c) => c.id === p.set)!;
    expect(set.bundle).toMatchObject({ saving: 1000, separateTotal: 5000, available: true });
    expect(set.bundle!.parts.map((i) => i.name).sort()).toEqual(["Кружка", "Чай"]);
    expect(v4CatalogList(r, B, { bundles: true }, x).items.map((c) => c.id)).toEqual([p.set]);
  });

  it("оценка покупателей; предзаказ, когда нет остатка", async () => {
    const { r, x } = await load();
    const cards = v4StoreProducts(r, B, x);
    expect(cards.find((c) => c.id === p.tea)!.rating).toEqual({ avg: 4, count: 1 });
    const pre = cards.find((c) => c.id === p.pre)!;
    expect(pre.inStock).toBe(false);
    expect(pre.preorder).toEqual({ from: "2027-01-10" });
  });

  it("оценки на странице товара — подтверждённые, имя сокращено, фильтр по оценке", async () => {
    const db = pgliteV4(pg, { botId: B });
    const page = await v4ReviewsPage(db, B, p.tea, {});
    expect(page.hasMore).toBe(false);
    expect(page.items).toMatchObject([{ rating: 4, buyer: "Айгерим С.", confirmed: true }]);
    expect((await v4ReviewsPage(db, B, p.tea, { rating: 5 })).items).toEqual([]);
    expect((await v4ReviewsPage(db, B, p.tea, { withPhoto: true })).items).toEqual([]);
  });

  it("«С этим берут» — пары товара из корзины; скрытый и уже в корзине — нет", async () => {
    const { r, x } = await load();
    expect(v4Upsell(r, B, x, [p.tea], 3).map((c) => c.id)).toEqual([p.mug]);
    expect(v4Upsell(r, B, x, [p.tea, p.mug], 3)).toEqual([]);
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
