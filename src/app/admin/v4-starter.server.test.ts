import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { NICHE_TEMPLATES } from "@/core/templates/niches";
import { createOrder } from "@/v4/core/money/money";
import { listProducts } from "@/v4/core/platform";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { applyV4Starter, publishV4Product, starterItems } from "./v4-starter.server";

/**
 * Примеры ниши в пустой каталог v4 (137, этап 10.7): кладутся скрытыми,
 * покупатель их не купит, пока продавец не нажал «Показать покупателям»;
 * второй набор — только в пустой каталог, даже при двух одновременных вызовах.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a137";
const B = "bbbbbbbb-0000-4000-8000-00000000b137";
const C = "cccccccc-0000-4000-8000-00000000c137";
const D = "dddddddd-0000-4000-8000-00000000d158";
const E = "eeeeeeee-0000-4000-8000-00000000e158";
let pg: PGlite;
const ctxOf = (id: string, vertical = "confectionery", default_locale = "ru", courses = false) =>
  ({
    tenant: { id, vertical, settings: { default_locale }, modules: { courses } },
  }) as unknown as TenantContext;

beforeAll(async () => {
  pg = await v4Db();
  for (const id of [A, B, C, D, E])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [id]);
  await pg.query("update v4.shops set timezone = 'Asia/Tashkent' where bot_id = $1", [E]);
}, 60_000);
afterAll(async () => pg?.close());

describe("примеры ниши в v4", () => {
  it("кладутся скрытыми с пометкой «Пример», покупатель их не купит; повтор — каталог не пуст", async () => {
    const ctx = ctxOf(A);
    const r = await applyV4Starter(ctx, pgliteV4(pg, { botId: A }));
    expect(r).toEqual({ ok: true, value: NICHE_TEMPLATES.confectionery.products.length });
    const list = await listProducts(pgliteV4(pg, { botId: A }), A);
    expect(list.length).toBe(NICHE_TEMPLATES.confectionery.products.length);
    expect(list.every((p) => p.status === "archived" && p.title.startsWith("Пример · "))).toBe(
      true,
    );
    // Торты — вещь: признак вещи из шаблона.
    expect(list.some((p) => p.physical)).toBe(true);

    const buyer = (
      await pg.query<{ id: string }>(
        "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', 'b') returning id",
        [A],
      )
    ).rows[0]!.id;
    const order = () =>
      createOrder(pgliteV4(pg, { botId: A }), {
        botId: A,
        buyerId: buyer,
        country: "KZ",
        productIds: [list[0]!.id],
        by: "bot",
      });
    expect((await order()).ok).toBe(false);

    expect(await applyV4Starter(ctx, pgliteV4(pg, { botId: A }))).toEqual({
      ok: false,
      code: "catalog_not_empty",
    });

    expect(await publishV4Product(ctx, list[0]!.id, pgliteV4(pg, { botId: A }))).toEqual({
      ok: true,
      value: true,
    });
    expect(await publishV4Product(ctx, list[0]!.id, pgliteV4(pg, { botId: A }))).toEqual({
      ok: true,
      value: false,
    });
    expect((await order()).ok).toBe(true);
  });

  it("два одновременных вызова кладут один набор", async () => {
    const ctx = ctxOf(B, "flowers", "kk");
    const rs = await Promise.all([
      applyV4Starter(ctx, pgliteV4(pg, { botId: B })),
      applyV4Starter(ctx, pgliteV4(pg, { botId: B })),
    ]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    const list = await listProducts(pgliteV4(pg, { botId: B }), B);
    expect(list.length).toBe(NICHE_TEMPLATES.flowers.products.length);
    expect(list[0]!.title.startsWith("Үлгі · ")).toBe(true);
  });

  it("чужой магазин не трогается: ни набор, ни показ", async () => {
    expect(await applyV4Starter(ctxOf(C), pgliteV4(pg, { botId: A }))).toEqual({
      ok: false,
      code: "foreign_bot",
    });
    const a = (await listProducts(pgliteV4(pg, { botId: A }), A)).find(
      (p) => p.status === "archived",
    )!;
    expect(await publishV4Product(ctxOf(C), a.id, pgliteV4(pg, { botId: C }))).toEqual({
      ok: true,
      value: false,
    });
    expect((await listProducts(pgliteV4(pg, { botId: C }), C)).length).toBe(0);
  });

  it("цена шаблона — целые деньги, в базе копейки/тиыны", () => {
    const items = starterItems(ctxOf(A, "digital", "en").tenant);
    expect(items[0]!.title.startsWith("Example · ")).toBe(true);
    expect(items[0]!.priceMinor).toBe(NICHE_TEMPLATES.digital.products[0]!.price * 100);
    expect(items.every((i) => !i.physical)).toBe(true);
  });

  type L = { title: string; position: number; body: string | null; open_day: number | null };
  const lessonsOf = async (bot: string) =>
    (
      await pg.query<L & { product_id: string }>(
        "select product_id, title, position, body, open_day from v4.lessons where bot_id = $1 order by position",
        [bot],
      )
    ).rows;

  it("с модулем «Курсы» — пример курса: три урока по дню, архивный, без потока", async () => {
    const ctx = ctxOf(D, "digital", "ru", true);
    const items = starterItems(ctx.tenant);
    expect(items).toHaveLength(NICHE_TEMPLATES.digital.products.length + 1);
    // Без «Курсов» примера курса нет.
    expect(starterItems(ctxOf(D, "digital").tenant)).toHaveLength(
      NICHE_TEMPLATES.digital.products.length,
    );
    expect(await applyV4Starter(ctx, pgliteV4(pg, { botId: D }))).toEqual({
      ok: true,
      value: items.length,
    });
    const course = (await listProducts(pgliteV4(pg, { botId: D }), D)).find((p) =>
      p.title.includes("Мини-курс"),
    )!;
    expect(course.status).toBe("archived");
    expect(course.physical).toBe(false);
    const ls = await lessonsOf(D);
    expect(ls.map((l) => [l.product_id, l.position, l.open_day])).toEqual([
      [course.id, 1, null],
      [course.id, 2, 1],
      [course.id, 3, 2],
    ]);
    expect(ls[0]!.title).toBe("Урок 1. Знакомство");
    expect(ls[0]!.body).toContain("ссылкой");
    const streams = await pg.query("select 1 from v4.course_streams where bot_id = $1", [D]);
    expect(streams.rows).toHaveLength(0);
  });

  it("онлайн-школа: набор больше не пустой — курс с потоком через 14 дней в 10:00 магазина и уроком раз в неделю", async () => {
    // Раньше у школы в шаблоне не было товаров — набор падал пустым списком.
    expect(NICHE_TEMPLATES.courses.products).toHaveLength(0);
    expect(starterItems(ctxOf(E, "courses").tenant)).toHaveLength(0);
    // Без «Курсов» базу не зовём: 0 примеров, панель пишет «примеров нет».
    expect(await applyV4Starter(ctxOf(E, "courses"), pgliteV4(pg, { botId: E }))).toEqual({
      ok: true,
      value: 0,
    });
    const ctx = ctxOf(E, "courses", "uz", true);
    expect(await applyV4Starter(ctx, pgliteV4(pg, { botId: E }))).toEqual({ ok: true, value: 1 });
    const [course] = await listProducts(pgliteV4(pg, { botId: E }), E);
    expect(course!.title.startsWith("Namuna · ")).toBe(true);
    expect((await lessonsOf(E)).map((l) => l.open_day)).toEqual([null, 7, 14]);
    const s = (
      await pg.query<{ title: string; local: string; days: number; created_by: string }>(
        `select title, created_by,
                to_char(starts_at at time zone 'Asia/Tashkent', 'HH24:MI') as local,
                ((starts_at at time zone 'Asia/Tashkent')::date
                  - (now() at time zone 'Asia/Tashkent')::date) as days
         from v4.course_streams where bot_id = $1`,
        [E],
      )
    ).rows;
    expect(s).toEqual([
      { title: "Birinchi oqim", local: "10:00", days: 14, created_by: "starter" },
    ]);
  });

  it("плохой урок или вещь с уроками — набор не кладётся целиком", async () => {
    const F = "ffffffff-0000-4000-8000-00000000f158";
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [F]);
    const call = (items: unknown) =>
      pg.query("select v4.add_starter($1, $2::jsonb)", [F, JSON.stringify(items)]);
    const ok = { title: "Пример", price_minor: 100 };
    await expect(call([ok, { ...ok, lessons: [{ title: "" }] }])).rejects.toThrow(/bad_status/);
    await expect(call([{ ...ok, physical: true, lessons: [{ title: "Урок" }] }])).rejects.toThrow(
      /bad_status/,
    );
    await expect(
      call([{ ...ok, lessons: [{ title: "Урок" }], stream: { title: "Поток", in_days: 0 } }]),
    ).rejects.toThrow(/bad_status/);
    expect((await pg.query("select 1 from v4.products where bot_id = $1", [F])).rows).toHaveLength(
      0,
    );
  });
});
