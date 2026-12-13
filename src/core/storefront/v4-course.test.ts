import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { v4CourseOf, v4CoursePreview } from "./v4-course";

/**
 * Страница курса у магазина на v4 (Mini App и сайт): программа и ближайший
 * поток — из схемы v4. Раньше страница читала настройки курса v3, которых у
 * курса v4 нет, и программа не показывалась вовсе.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000c0158";
const NOW = new Date("2027-02-01T09:00:00Z");
const L = (
  product_id: string,
  position: number,
  open_day: number | null,
  title = `Урок ${position}`,
) => ({
  product_id,
  title,
  position,
  open_day,
});

describe("программа курса v4 на странице товара", () => {
  it("ровный шаг — «раз в n дней», все в день 0 — «сразу», иначе — по расписанию", () => {
    const daily = v4CourseOf(
      "p",
      [L("p", 2, 1), L("p", 1, null), L("p", 3, 2), L("x", 1, 0)],
      [],
      NOW,
    )!;
    expect(daily.lessons.map((l) => [l.no, l.title])).toEqual([
      [1, "Урок 1"],
      [2, "Урок 2"],
      [3, "Урок 3"],
    ]);
    expect([daily.everyDays, daily.byDate]).toEqual([1, false]);
    const all = v4CourseOf("p", [L("p", 1, 0), L("p", 2, null)], [], NOW)!;
    expect([all.everyDays, all.byDate]).toEqual([null, false]);
    const sched = v4CourseOf("p", [L("p", 1, 0), L("p", 2, 3), L("p", 3, 10)], [], NOW)!;
    expect([sched.everyDays, sched.byDate]).toEqual([null, true]);
    // Без уроков — не курс: обычная карточка товара.
    expect(v4CourseOf("p", [L("x", 1, 0)], [], NOW)).toBeNull();
  });

  it("поток — ближайший, в который ещё идёт набор; прошедшие не показываются", () => {
    const c = v4CourseOf(
      "p",
      [L("p", 1, 0)],
      [
        { title: "Осень", starts_at: "2027-01-10T05:00:00Z", enroll_until: null },
        { title: "Весна", starts_at: "2027-03-01T05:00:00Z", enroll_until: null },
        { title: "Зима", starts_at: "2027-01-25T05:00:00Z", enroll_until: "2027-02-05T00:00:00Z" },
      ],
      NOW,
    )!;
    expect(c.cohort).toEqual({ title: "Зима", start: "2027-01-25T05:00:00.000Z" });
    expect(c.enrollOpen).toBe(true);
    expect(c.lessons.every((l) => !l.homework && l.open === null)).toBe(true);
  });

  let pg: PGlite;
  beforeAll(async () => {
    pg = await v4Db();
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  }, 60_000);
  afterAll(async () => pg?.close());

  it("из базы v4: уроки товара и поток; без модуля «Курсы» — нет программы", async () => {
    const pid = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Курс', 'file', 100) returning id",
        [A],
      )
    ).rows[0]!.id;
    for (const [pos, day] of [
      [1, null],
      [2, 7],
      [3, 14],
    ] as const)
      await pg.query(
        "insert into v4.lessons (bot_id, product_id, title, position, body, open_day) values ($1, $2, $3, $4, 'секрет урока', $5)",
        [A, pid, `Урок ${pos}`, pos, day],
      );
    await pg.query(
      "insert into v4.course_streams (bot_id, product_id, title, starts_at, created_by) values ($1, $2, 'Первый поток', now() + interval '10 days', 'test')",
      [A, pid],
    );
    const ctx = (courses: boolean) =>
      ({ tenant: { id: A, modules: { courses } } }) as unknown as TenantContext;
    const c = await v4CoursePreview(ctx(true), pid, new Date(), pgliteV4(pg, { botId: A }));
    expect(c?.lessons.map((l) => l.title)).toEqual(["Урок 1", "Урок 2", "Урок 3"]);
    expect(c?.everyDays).toBe(7);
    expect(c?.cohort?.title).toBe("Первый поток");
    // Тексты уроков на страницу не уходят.
    expect(JSON.stringify(c)).not.toContain("секрет");
    expect(
      await v4CoursePreview(ctx(false), pid, new Date(), pgliteV4(pg, { botId: A })),
    ).toBeNull();
  });
});
