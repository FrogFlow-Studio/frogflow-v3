import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { emptyMemory, shopTurn } from "./shop-turn";
import type { ShopMemory } from "./turn/memory";

/**
 * Тест к уроку в чате (156, как v3 course-quiz): кнопка урока «Пройти тест» вместо
 * «Пройдено»; вопросы по одному без верных ответов; несколько верных — отметки и
 * «Готово»; оценивает сервер; пройден — урок засчитан и кнопка следующего урока;
 * лимит попыток, пауза между ними, пауза и сброс продавцом; двойное нажатие — одна
 * попытка; старая кнопка вопроса — текущий вопрос; в Direct — номером; закрытый урок
 * и чужой ученик — тест недоступен; тест изменился посреди ответов — начать заново.
 */
const A = "a7a7a7a7-0000-4000-8000-000000015601";
let pg: PGlite;
const L: string[] = [];
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "kaspi", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

const QUIZ = {
  questions: [
    { text: "Какой клей для ресниц?", options: ["Обычный", "Специальный"], correct: [1] },
    {
      text: "Что нужно для объёма?",
      options: ["Пинцет", "Клей", "Молоток"],
      correct: [0, 1],
    },
  ],
  pass: 100,
  maxAttempts: 2,
};

async function student(ext: string, channel: string, course: string | null) {
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', 'ru') returning id",
      [A],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, $2, $3, $4)",
    [A, channel, ext, b],
  );
  if (course)
    await pg.query(
      `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
       values ($1, $2, $3, 'club', 'active', 'manual', now() - interval '3 days', now() + interval '60 days', 'test')`,
      [A, b, course],
    );
  return b;
}

type Tap = { kind: "text"; text: string } | { kind: "button"; data: string };

/** Чат одного ученика: память переходит от хода к ходу, как в боте. */
function chat(chatId: string, channel: "telegram" | "instagram" = "telegram") {
  let memory: ShopMemory = emptyMemory();
  const go = async (tap: Tap, now?: Date, keep = false) => {
    const before = memory;
    const r = await shopTurn(pgliteV4(pg, { botId: A }), {
      botId: A,
      channel,
      chatId,
      shop,
      memory: structuredClone(before),
      tap,
      ...(now ? { now: now.getTime() } : {}),
    });
    if (!keep) memory = r.memory;
    return r;
  };
  return {
    get memory() {
      return memory;
    },
    set memory(m: ShopMemory) {
      memory = m;
    },
    go,
    async tap(data: string, now?: Date) {
      const r = await go({ kind: "button", data }, now);
      if (!r.delivery) throw new Error(`нет карточки на ${data}`);
      return (r.delivery as { card: { text: string; buttons: { label: string; data: string }[] } })
        .card;
    },
    async say(text: string) {
      const r = await go({ kind: "text", text });
      return (r.delivery as { card: { text: string; buttons: { label: string; data: string }[] } })
        .card;
    },
  };
}

const attempts = async (lesson: string) =>
  (
    await pg.query<{ n: number; passed: boolean }>(
      "select n, passed from v4.quiz_attempts where lesson_id = $1 order by buyer_id, n",
      [lesson],
    )
  ).rows;

const done = async (buyer: string, lesson: string) =>
  (
    await pg.query("select 1 from v4.lesson_progress where buyer_id = $1 and lesson_id = $2", [
      buyer,
      lesson,
    ])
  ).rows.length === 1;

let B1: string, B2: string, B3: string, B4: string, B5: string, B6: string;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const course = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Ресницы с нуля', 'club', 1000000) returning id",
      [A],
    )
  ).rows[0]!.id;
  for (const [i, [title, day]] of (
    [
      ["Инструменты", 0],
      ["Изгибы", 0],
      ["Объёмы", 30],
    ] as const
  ).entries())
    L.push(
      (
        await pg.query<{ id: string }>(
          "insert into v4.lessons (bot_id, product_id, title, position, open_day, body) values ($1, $2, $3, $4, $5, 'Текст') returning id",
          [A, course, title, i + 1, day],
        )
      ).rows[0]!.id,
    );
  const seller = pgliteV4(pg, { botId: A });
  for (const id of [L[0]!, L[2]!]) {
    const r = await seller.call("set_lesson_quiz", {
      p_bot_id: A,
      p_lesson_id: id,
      p_quiz: QUIZ,
      p_by: "seller:test",
    });
    expect(r[0]?.set_lesson_quiz).toBe("ok");
  }
  B1 = await student("15601", "telegram", course);
  B2 = await student("15602", "telegram", course);
  B3 = await student("15603", "telegram", null);
  B4 = await student("15604", "telegram", course);
  B5 = await student("ig-15605", "instagram", course);
  B6 = await student("15606", "telegram", course);
}, 60_000);
afterAll(async () => pg?.close());

describe("тест к уроку в чате", () => {
  it("урок с тестом: «Пройти тест» вместо «Пройдено», вручную не засчитать", async () => {
    const c = chat("15601");
    const card = await c.tap(`lesson:${L[0]}`);
    expect(card.buttons.map((b) => b.data)).toContain(`lq:${L[0]}`);
    expect(card.buttons.map((b) => b.data)).not.toContain(`ldone:${L[0]}`);
    // Урок без теста — по-прежнему «Пройдено».
    expect((await c.tap(`lesson:${L[1]}`)).buttons.map((b) => b.data)).toContain(`ldone:${L[1]}`);
    const after = await c.tap(`ldone:${L[0]}`);
    expect(after.text).toContain("засчитывается после теста");
    expect(await done(B1, L[0]!)).toBe(false);
  });

  it("вопросы без ответов, неверно — результат и попытки, лимит закрывает тест", async () => {
    const c = chat("15601");
    const q1 = await c.tap(`lq:${L[0]}`);
    expect(q1.text).toContain("Вопрос 1 из 2");
    expect(q1.text).toContain("Какой клей для ресниц?");
    expect(q1.buttons.map((b) => b.label)).toEqual(["Обычный", "Специальный"]);
    expect(JSON.stringify(q1)).not.toContain("correct");
    const q2 = await c.tap("lqa:0:0");
    expect(q2.text).toContain("Вопрос 2 из 2");
    expect(q2.text).toContain("несколько ответов");
    expect(q2.buttons.map((b) => b.data)).toEqual(["lqa:1:0", "lqa:1:1", "lqa:1:2", "lqd:1"]);
    await c.tap("lqa:1:0");
    const res = await c.tap("lqd:1");
    expect(res.text).toContain("Результат: 0 из 2");
    expect(res.text).toContain("Осталось попыток: 1");
    expect(res.buttons.map((b) => b.data)).toContain(`lq:${L[0]}`);
    expect(c.memory.lessonQuiz).toBeUndefined();
    expect(await done(B1, L[0]!)).toBe(false);

    await c.tap(`lq:${L[0]}`);
    await c.tap("lqa:0:0");
    await c.tap("lqa:1:2");
    const last = await c.tap("lqd:1");
    expect(last.text).toContain("Осталось попыток: 0");
    expect(last.buttons.map((b) => b.data)).not.toContain(`lq:${L[0]}`);
    const closed = await c.tap(`lq:${L[0]}`);
    expect(closed.text).toContain("Попытки теста закончились");
    expect((await attempts(L[0]!)).length).toBe(2);
  });

  it("верно, с отметками и «Готово»: урок засчитан, следующий урок, пересдать нельзя", async () => {
    const c = chat("15602");
    await c.tap(`lq:${L[0]}`);
    await c.tap("lqa:0:1");
    // «Готово» без отметок ничего не сдаёт.
    expect((await c.tap("lqd:1")).text).toContain("Вопрос 2 из 2");
    const marked = await c.tap("lqa:1:0");
    expect(marked.buttons[0]!.label).toBe("☑️ Пинцет");
    await c.tap("lqa:1:2");
    await c.tap("lqa:1:2"); // снять отметку
    await c.tap("lqa:1:1");
    const res = await c.tap("lqd:1");
    expect(res.text).toContain("Тест пройден: 2 из 2");
    expect(res.buttons.map((b) => b.data)).toEqual([`lesson:${L[1]}`, "lessons"]);
    expect(await done(B2, L[0]!)).toBe(true);
    const card = await c.tap(`lesson:${L[0]}`);
    expect(card.text).toContain("пройден");
    expect(card.buttons.map((b) => b.data)).not.toContain(`lq:${L[0]}`);
    expect((await c.tap(`lq:${L[0]}`)).text).toContain("уже прошли");
  });

  it("двойное нажатие последнего ответа — одна попытка", async () => {
    const c = chat("15604");
    await c.tap(`lq:${L[0]}`);
    await c.tap("lqa:0:1");
    await c.tap("lqa:1:0");
    const held = c.memory;
    await c.tap("lqd:1");
    // Повтор того же события: память до первого нажатия.
    c.memory = held;
    const again = await c.go({ kind: "button", data: "lqd:1" });
    expect(again.silent).toBe(true);
    const mine = (
      await pg.query("select n from v4.quiz_attempts where buyer_id = $1 and lesson_id = $2", [
        B4,
        L[0],
      ])
    ).rows;
    expect(mine.length).toBe(1);
  });

  it("старая кнопка вопроса показывает текущий, кнопка без начатого теста молчит", async () => {
    const c = chat("15606");
    expect((await c.go({ kind: "button", data: "lqa:0:1" })).silent).toBe(true);
    await c.tap(`lq:${L[0]}`);
    await c.tap("lqa:0:1");
    const cur = await c.tap("lqa:0:0");
    expect(cur.text).toContain("Вопрос 2 из 2");
    expect(c.memory.lessonQuiz?.a).toEqual([[1]]);
  });

  it("пауза между попытками, пауза и сброс продавцом", async () => {
    const seller = pgliteV4(pg, { botId: A });
    await seller.call("set_lesson_quiz", {
      p_bot_id: A,
      p_lesson_id: L[0],
      p_quiz: { ...QUIZ, maxAttempts: undefined, pauseMin: 10 },
      p_by: "seller:test",
    });
    const c = chat("15606");
    const t0 = new Date();
    await c.tap(`lq:${L[0]}`, t0);
    await c.tap("lqa:0:0", t0);
    await c.tap("lqa:1:0", t0);
    await c.tap("lqd:1", t0);
    expect((await c.tap(`lq:${L[0]}`, new Date(t0.getTime() + 60_000))).text).toContain(
      "через 9 мин",
    );
    expect((await c.tap(`lq:${L[0]}`, new Date(t0.getTime() + 11 * 60_000))).text).toContain(
      "Вопрос 1 из 2",
    );
    await seller.call("pause_quiz", {
      p_bot_id: A,
      p_buyer_id: B6,
      p_lesson_id: L[0],
      p_by: "seller:test",
    });
    // Начатый тест упирается в паузу при сдаче.
    await c.tap("lqa:0:1", new Date(t0.getTime() + 12 * 60_000));
    await c.tap("lqa:1:0", new Date(t0.getTime() + 12 * 60_000));
    await c.tap("lqa:1:1", new Date(t0.getTime() + 12 * 60_000));
    const paused = await c.tap("lqd:1", new Date(t0.getTime() + 12 * 60_000));
    expect(paused.text).toContain("приостановлен");
    expect(await done(B6, L[0]!)).toBe(false);
    await seller.call("reset_quiz", {
      p_bot_id: A,
      p_buyer_id: B6,
      p_lesson_id: L[0],
      p_by: "seller:test",
    });
    expect((await c.tap(`lq:${L[0]}`)).text).toContain("Вопрос 1 из 2");
  });

  it("Direct: вопросы номером", async () => {
    const c = chat("ig-15605", "instagram");
    const q1 = await c.tap(`lq:${L[0]}`);
    expect(q1.text).toContain("1. Обычный");
    expect(q1.text).toContain("2. Специальный");
    const q2 = await c.say("2");
    expect(q2.text).toContain("Вопрос 2 из 2");
    expect(q2.text).toContain("4. ✅ Готово");
    await c.say("1");
    await c.say("2");
    const res = await c.say("4");
    expect(res.text).toContain("Тест пройден");
    expect(await done(B5, L[0]!)).toBe(true);
  });

  it("закрытый урок и чужой ученик — тест недоступен, урок не засчитан", async () => {
    expect((await chat("15601").tap(`lq:${L[2]}`)).text).toContain("недоступен");
    expect((await chat("15603").tap(`lq:${L[0]}`)).text).toContain("недоступен");
    expect(await done(B3, L[0]!)).toBe(false);
  });

  it("тест изменился посреди ответов — начать заново, попытки нет", async () => {
    const seller = pgliteV4(pg, { botId: A });
    const d = chat("15606");
    await d.tap(`lq:${L[0]}`);
    await d.tap("lqa:0:1");
    await seller.call("set_lesson_quiz", {
      p_bot_id: A,
      p_lesson_id: L[0],
      p_quiz: { questions: [QUIZ.questions[0]], pass: 100 },
      p_by: "seller:test",
    });
    const before = (await attempts(L[0]!)).length;
    const r = await d.tap("lqa:1:0");
    expect(r.text).toContain("изменил тест");
    expect((await attempts(L[0]!)).length).toBe(before);
  });

  it("база сама проверяет оценку и порог", async () => {
    const db = pgliteV4(pg, { botId: A });
    const bad = await db.call("submit_lesson_quiz", {
      p_bot_id: A,
      p_buyer_id: B6,
      p_lesson_id: L[0],
      p_score: 5,
      p_total: 1,
      p_expected: 0,
      p_by: "chat:telegram",
    });
    expect(bad[0]?.submit_lesson_quiz).toEqual({ ok: false, reason: "bad_answers" });
    const noQuiz = await db.call("submit_lesson_quiz", {
      p_bot_id: A,
      p_buyer_id: B6,
      p_lesson_id: L[1],
      p_score: 1,
      p_total: 1,
      p_expected: 0,
      p_by: "chat:telegram",
    });
    expect(noQuiz[0]?.submit_lesson_quiz).toEqual({ ok: false, reason: "no_quiz" });
    const wrongBot = await db.call("set_lesson_quiz", {
      p_bot_id: "a7a7a7a7-0000-4000-8000-000000015699",
      p_lesson_id: L[0],
      p_quiz: QUIZ,
      p_by: "seller:test",
    });
    expect(wrongBot[0]?.set_lesson_quiz).toBe("no_lesson");
    const badQuiz = await db.call("set_lesson_quiz", {
      p_bot_id: A,
      p_lesson_id: L[0],
      p_quiz: { questions: [] },
      p_by: "seller:test",
    });
    expect(badQuiz[0]?.set_lesson_quiz).toBe("bad_quiz");
  });
});
