import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lessonsByBot, setLessonsByBot } from "../core/lessons-by-bot";
import { pgliteV4, v4Db } from "../test/pg";
import {
  LESSON_BY_BOT_TEXTS as T,
  sellerLessonTurn,
  type SellerLessonInput,
} from "./lesson-by-bot";

/**
 * Урок сообщением боту (172), как v3 lessons_by_bot: продавец шлёт ссылку с
 * подписью — урок в курс. Выключено — не трогает; номер из подписи — в тот
 * урок; та же ссылка дважды — один раз; два курса — вопрос кнопками, нажатие
 * добавляет в выбранный; видео файлом — просьба прислать ссылку; ответ на
 * сообщение и группа — не урок; чужой магазин урок не добавит.
 */
const S = "1b1b1b1b-0000-4000-8000-000000017201";
const OTHER = "1b1b1b1b-0000-4000-8000-000000017202";
const RACE = "1b1b1b1b-0000-4000-8000-000000017203";
let pg: PGlite;
let courseA = "";

const msg = (text: string | null, extra: Partial<SellerLessonInput> = {}): SellerLessonInput =>
  ({
    kind: "message",
    text,
    private: true,
    replied: false,
    video: false,
    ...extra,
  }) as SellerLessonInput;

const turn = (input: SellerLessonInput, botId = S, lang = "ru") =>
  sellerLessonTurn(pgliteV4(pg, { botId }), { botId, lang, input });

async function lessons(product: string) {
  return (
    await pg.query<{ title: string; link: string | null; body: string | null }>(
      "select title, link, body from v4.lessons where product_id = $1 order by position",
      [product],
    )
  ).rows;
}

async function product(botId: string, title: string, lesson: string | null) {
  const id = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, $2, 'club', 100000) returning id",
      [botId, title],
    )
  ).rows[0]!.id;
  if (lesson) await pg.query("select v4.append_lesson($1, $2, $3)", [botId, id, lesson]);
  return id;
}

beforeAll(async () => {
  pg = await v4Db();
  for (const b of [S, OTHER, RACE])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [b]);
  courseA = await product(S, "Ресницы с нуля", "Модуль 1 · 1.1. Знакомство");
}, 60_000);
afterAll(async () => pg.close());

describe("урок сообщением боту (172)", () => {
  it("выключено — не урок, обычный чат продавца", async () => {
    expect(await lessonsByBot(pgliteV4(pg, { botId: S }), S)).toBe(false);
    expect(await turn(msg("1.2 Материалы https://youtu.be/a1"))).toBeNull();
    expect(await lessons(courseA)).toHaveLength(1);
  });

  it("ссылка с подписью — новый урок в конце; номер из подписи — в тот урок; повтор — нет", async () => {
    expect(await setLessonsByBot(pgliteV4(pg, { botId: S }), { botId: S, on: true })).toBe(true);
    const added = await turn(msg("2.1 Практика https://youtu.be/b2"));
    expect(added?.text).toContain("✅ Новый урок 2 «2.1 Практика» в курсе «Ресницы с нуля».");
    expect(added?.buttons[0]?.data).toMatch(/^lbv:/);
    const into = await turn(msg("1.1 https://youtu.be/c3"));
    expect(into?.text).toContain("Ссылка добавлена в урок 1 «Модуль 1 · 1.1. Знакомство»");
    const more = await turn(msg("1.1 https://youtu.be/d4"));
    expect(more?.text).toContain("урок 1");
    expect((await turn(msg("1.1 https://youtu.be/c3")))?.text).toBe(T.again.ru);
    expect(await lessons(courseA)).toEqual([
      {
        title: "Модуль 1 · 1.1. Знакомство",
        link: "https://youtu.be/c3",
        body: "https://youtu.be/d4",
      },
      { title: "2.1 Практика", link: "https://youtu.be/b2", body: null },
    ]);
  });

  it("без подписи — «Урок N» на языке продавца; кнопка «Посмотреть» показывает урок со ссылкой", async () => {
    const r = await turn(msg("https://youtu.be/e5"), S, "kk");
    expect(r?.text).toContain("3-сабақ");
    const view = await turn({ kind: "tap", data: r!.buttons[0]!.data, question: null });
    expect(view?.text).toBe("📖 3. 3-сабақ");
    expect(view?.buttons[0]?.url).toBe("https://youtu.be/e5");
  });

  it("видео файлом — просьба прислать ссылку; ответ на сообщение и группа — не урок", async () => {
    expect((await turn(msg(null, { video: true })))?.text).toBe(T.videoFile.ru);
    expect(await turn(msg("1.3 https://youtu.be/f6", { replied: true }))).toBeNull();
    expect(await turn(msg("1.3 https://youtu.be/f6", { private: false }))).toBeNull();
    expect(await turn(msg("просто текст"))).toBeNull();
  });

  it("два курса — вопрос кнопками; нажатие добавляет в выбранный, повторное — нет", async () => {
    const courseB = await product(S, "Брови", "Урок 1");
    const q = await turn(msg("Новая техника https://youtu.be/g7"));
    expect(q?.text.startsWith(T.which.ru)).toBe(true);
    expect(q?.buttons.map((b) => b.label)).toEqual(["Брови", "Ресницы с нуля"]);
    const tap = { kind: "tap" as const, data: `lbb:${courseB}`, question: q!.text };
    expect((await turn(tap))?.text).toContain("в курсе «Брови»");
    expect((await turn(tap))?.text).toBe(T.again.ru);
    expect((await lessons(courseB)).map((l) => l.title)).toEqual(["Урок 1", "Новая техника"]);
    // Номер есть только в одном курсе — без вопроса.
    expect((await turn(msg("1.1 https://youtu.be/h8")))?.text).toContain("Ресницы с нуля");
  });

  it("чужой курс по кнопке и чужой магазин — урок не добавляется", async () => {
    const foreign = await product(OTHER, "Чужой", "Урок 1");
    const q = `${T.which.ru}\n\nhttps://youtu.be/i9`;
    expect(await turn({ kind: "tap", data: `lbb:${foreign}`, question: q })).toBeNull();
    await expect(
      pgliteV4(pg, { botId: S }).call("add_bot_lesson", {
        p_bot_id: OTHER,
        p_product_id: foreign,
        p_title: "x",
        p_link: "https://youtu.be/i9",
        p_target: null,
        p_fallback: "",
      }),
    ).rejects.toThrow();
    expect(await lessons(foreign)).toHaveLength(1);
  });

  it("две записи разом в один курс — два урока с разными номерами", async () => {
    const courseC = await product(RACE, "Гонка", "Урок 1");
    await setLessonsByBot(pgliteV4(pg, { botId: RACE }), { botId: RACE, on: true });
    const [a, b] = await Promise.all([
      turn(msg("https://youtu.be/j1"), RACE),
      turn(msg("https://youtu.be/j2"), RACE),
    ]);
    expect([a?.text, b?.text].some((t) => t?.includes("Урок 2"))).toBe(true);
    expect((await lessons(courseC)).map((l) => l.title)).toEqual(["Урок 1", "Урок 2", "Урок 3"]);
  });
});
