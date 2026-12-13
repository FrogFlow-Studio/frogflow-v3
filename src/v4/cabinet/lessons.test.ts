import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { issueCabinetLink } from "../core/access/access";
import { listLessons } from "../core/platform";
import { setLessonContent, setLessonDay } from "../seller/streams";
import { pgliteV4, v4Db } from "../test/pg";
import { cabinetComplete, openCabinet } from "./cabinet";

/**
 * Уроки у ученика (067): продавец пишет текст и ссылку урока; в кабинете по ссылке
 * открытый урок — с текстом, ссылкой и «Пройдено», закрытый — только название и
 * дата (текст наружу не уходит). «Пройдено» у закрытого — closed, повтор — already,
 * чужая ссылка — no_access. Плохая ссылка урока и чужой магазин — отказ.
 */
const A = "a0a0a0a0-0000-4000-8000-000000006901";
const B = "b0b0b0b0-0000-4000-8000-000000006902";
const D = 86_400_000;
let pg: PGlite;
let course = "";
const lessons: string[] = [];
let buyer = "";
let token = "";

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  course = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Ресницы с нуля', 'club', 1000000) returning id",
      [A],
    )
  ).rows[0]!.id;
  for (const [i, title] of ["Инструменты", "Изгибы"].entries())
    lessons.push(
      (
        await pg.query<{ id: string }>(
          "insert into v4.lessons (bot_id, product_id, title, position) values ($1, $2, $3, $4) returning id",
          [A, course, title, i + 1],
        )
      ).rows[0]!.id,
    );
  buyer = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', 'Жанна') returning id",
      [A],
    )
  ).rows[0]!.id;
  const at = new Date(Date.now() - D).toISOString();
  await pg.query(
    `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by, created_at)
     values ($1, $2, $3, 'club', 'active', 'manual', $4, $4::timestamptz + interval '90 days', 'test', $4)`,
    [A, buyer, course, at],
  );
  token = (await issueCabinetLink(pgliteV4(pg), A, buyer)).token;
}, 60_000);
afterAll(async () => pg?.close());

const db = () => pgliteV4(pg, { botId: A });

describe("уроки в кабинете v4", () => {
  it("текст и ссылка: плохая ссылка, чужой магазин — отказ; панель видит сохранённое", async () => {
    const set = (bot: string, lessonId: string, body: string | null, link: string | null) =>
      setLessonContent(pgliteV4(pg, { botId: bot }), { botId: bot, lessonId, body, link, by: "s" });
    expect(await set(A, lessons[0]!, "x", "http://video")).toEqual({
      ok: false,
      code: "bad_link",
    });
    expect(await set(B, lessons[0]!, "x", null)).toEqual({ ok: false, code: "no_lesson" });
    expect(await set(A, lessons[0]!, "Пинцеты и клей.", "https://video.example/1")).toEqual({
      ok: true,
    });
    expect(await set(A, lessons[1]!, "Секрет изгиба C.", "https://video.example/2")).toEqual({
      ok: true,
    });
    expect(await setLessonDay(db(), { botId: A, lessonId: lessons[1]!, day: 30, by: "s" })).toEqual(
      { ok: true },
    );
    const row = (await listLessons(db(), A)).find((l) => l.id === lessons[0]);
    expect(row).toMatchObject({ body: "Пинцеты и клей.", link: "https://video.example/1" });
  });

  it("кабинет: открытый урок с текстом и ссылкой, закрытый — без текста", async () => {
    const cab = await openCabinet(pgliteV4(pg), A, token);
    const ls = cab!.entries[0]!.lessons;
    expect(ls.map((l) => [l.title, l.open, l.done])).toEqual([
      ["Инструменты", true, false],
      ["Изгибы", false, false],
    ]);
    expect(ls[0]).toMatchObject({ body: "Пинцеты и клей.", link: "https://video.example/1" });
    expect(ls[1]).toMatchObject({ body: null, link: null });
    expect(JSON.stringify(cab)).not.toContain("Секрет изгиба");
  });

  it("«Пройдено»: открытый — ok, повтор — already, закрытый — closed, чужая ссылка — no_access", async () => {
    const svc = pgliteV4(pg);
    expect(await cabinetComplete(svc, A, token, lessons[0]!)).toBe("ok");
    expect(await cabinetComplete(svc, A, token, lessons[0]!)).toBe("already");
    expect(await cabinetComplete(svc, A, token, lessons[1]!)).toBe("closed");
    expect(await cabinetComplete(svc, B, token, lessons[0]!)).toBe("no_access");
    expect(await cabinetComplete(svc, A, "x".repeat(32), lessons[0]!)).toBe("no_access");
    const cab = await openCabinet(svc, A, token);
    expect(cab!.entries[0]!.lessons[0]!.done).toBe(true);
  });

  it("урок с тестом (156): в кабинете помечен, «Пройдено» не засчитывает — quiz", async () => {
    const svc = pgliteV4(pg);
    const id = (
      await pg.query<{ id: string }>(
        "insert into v4.lessons (bot_id, product_id, title, position) values ($1, $2, 'Итог', 3) returning id",
        [A, course],
      )
    ).rows[0]!.id;
    await db().call("set_lesson_quiz", {
      p_bot_id: A,
      p_lesson_id: id,
      p_quiz: { questions: [{ text: "Клей?", options: ["Да", "Нет"], correct: [0] }], pass: 100 },
      p_by: "seller:test",
    });
    const l = (await openCabinet(svc, A, token))!.entries[0]!.lessons.find((x) => x.id === id)!;
    expect([l.open, l.quiz]).toEqual([true, true]);
    expect(await cabinetComplete(svc, A, token, id)).toBe("quiz");
    expect(
      (await openCabinet(svc, A, token))!.entries[0]!.lessons.find((x) => x.id === id)!.done,
    ).toBe(false);
  });
});
