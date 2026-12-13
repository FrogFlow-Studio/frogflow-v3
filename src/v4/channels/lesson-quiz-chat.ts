import {
  answersFit,
  gradeQuiz,
  parseQuiz,
  publicQuiz,
  type LessonQuiz,
  type PublicQuiz,
} from "@/core/courses/lesson-quiz";
import type { V4Db } from "../core/db";
import { LESSON_CHAT_TEXTS, LESSON_QUIZ_TEXTS as T } from "./buyer-texts";
import type { CardButton, CardChannel, CardLang, ShopCard } from "./card";
import { buyerOf, cardLang, quiet, show, spokenLang } from "./turn/common";
import type { ShopMemory, ShopTurnResult } from "./turn/memory";

/**
 * Тест к уроку в чате бота (156), как в v3 (channels/telegram/course-quiz): кнопка
 * урока `lq:<урок>` начинает тест, вопросы по одному, варианты кнопками (в Direct —
 * номером): `lqa:<вопрос>:<вариант>`; при нескольких верных — отметки и «Готово»
 * `lqd:<вопрос>`. Верные ответы в чат не уходят: вопросы показываются без них
 * (publicQuiz), оценивает сервер (gradeQuiz). Попытка пишется один раз: в памяти —
 * сколько попыток было при начале, база принимает попытку только при том же числе
 * (submit_lesson_quiz). Кнопка старого вопроса показывает текущий.
 */

export type QuizGateState = "ok" | "paused" | "limit" | "pause";

export type BuyerLessonQuiz =
  | { state: "no_access" | "no_quiz" | "closed" }
  | {
      state: "ok";
      quiz: LessonQuiz;
      title: string;
      done: boolean;
      attempts: number;
      passed: boolean;
      gate: QuizGateState;
      waitMin: number | null;
      attemptsLeft: number | null;
    };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Тест урока для ученика: только открытый урок его живого доступа. */
export async function buyerLessonQuiz(
  db: V4Db,
  input: { botId: string; buyerId: string; lessonId: string; now?: Date },
): Promise<BuyerLessonQuiz> {
  const raw = (
    await db.call("buyer_lesson_quiz", {
      p_bot_id: input.botId,
      p_buyer_id: input.buyerId,
      p_lesson_id: input.lessonId,
      ...(input.now ? { p_now: input.now.toISOString() } : {}),
    })
  )[0]?.buyer_lesson_quiz as Record<string, unknown> | null | undefined;
  const state = raw?.state;
  if (state === "no_quiz" || state === "closed") return { state };
  if (state !== "ok" || !raw) return { state: "no_access" };
  const quiz = parseQuiz(raw.quiz);
  if (!quiz) return { state: "no_quiz" };
  const gate = raw.gate;
  return {
    state: "ok",
    quiz,
    title: String(raw.title ?? ""),
    done: raw.done === true,
    attempts: num(raw.attempts) ?? 0,
    passed: raw.passed === true,
    gate: gate === "paused" || gate === "limit" || gate === "pause" ? gate : "ok",
    waitMin: num(raw.wait_min),
    attemptsLeft: num(raw.attempts_left),
  };
}

export type LessonQuizSubmit =
  | {
      ok: true;
      passed: boolean;
      score: number;
      total: number;
      pass: number;
      attemptsLeft: number | null;
      nextLesson: string | null;
    }
  | {
      ok: false;
      reason:
        "no_quiz" | "no_access" | "closed" | "bad_answers" | "stale" | "paused" | "limit" | "pause";
      waitMin?: number;
    };

const REASONS = new Set([
  "no_quiz",
  "no_access",
  "closed",
  "bad_answers",
  "stale",
  "paused",
  "limit",
  "pause",
]);

/** Сдать тест: score из total верных по оценке сервера; expected — попыток при начале. */
export async function submitLessonQuiz(
  db: V4Db,
  input: {
    botId: string;
    buyerId: string;
    lessonId: string;
    score: number;
    total: number;
    expected: number;
    by: string;
    now?: Date;
  },
): Promise<LessonQuizSubmit> {
  const r = (
    await db.call("submit_lesson_quiz", {
      p_bot_id: input.botId,
      p_buyer_id: input.buyerId,
      p_lesson_id: input.lessonId,
      p_score: input.score,
      p_total: input.total,
      p_expected: input.expected,
      p_by: input.by,
      ...(input.now ? { p_now: input.now.toISOString() } : {}),
    })
  )[0]?.submit_lesson_quiz as Record<string, unknown> | null | undefined;
  if (r?.ok === true)
    return {
      ok: true,
      passed: r.passed === true,
      score: num(r.score) ?? 0,
      total: num(r.total) ?? input.total,
      pass: num(r.pass) ?? 70,
      attemptsLeft: num(r.attempts_left),
      nextLesson: typeof r.next_lesson === "string" ? r.next_lesson : null,
    };
  const reason = typeof r?.reason === "string" && REASONS.has(r.reason) ? r.reason : "no_access";
  const waitMin = num(r?.wait_min);
  return {
    ok: false,
    reason: reason as Extract<LessonQuizSubmit, { ok: false }>["reason"],
    ...(waitMin !== null ? { waitMin } : {}),
  };
}

type TurnInput = {
  botId: string;
  channel: CardChannel;
  chatId: string;
  memory: ShopMemory;
  country?: string | null;
  language?: string | null;
};

const fill = (t: string, v: Record<string, string | number>) =>
  t.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));

function textCard(text: string, buttons: CardButton[]): ShopCard {
  return { screen: "lesson", text, buttons };
}

const toLesson = (lang: CardLang, lessonId: string): CardButton => ({
  label: T.TO_LESSON[lang],
  data: `lesson:${lessonId}`,
});
const allLessons = (lang: CardLang): CardButton => ({
  label: LESSON_CHAT_TEXTS.ALL[lang],
  data: "lessons",
});

/** Вопрос: варианты кнопками; при нескольких верных — отметки и «Готово». */
export function questionCard(quiz: PublicQuiz, q: number, sel: number[], lang: CardLang): ShopCard {
  const question = quiz.questions[q]!;
  const head = fill(T.ASK[lang], { n: q + 1, total: quiz.questions.length });
  const buttons: CardButton[] = question.options.map((o, i) => ({
    label: (question.multi ? `${sel.includes(i) ? "☑️" : "⬜"} ${o}` : o).slice(0, 60),
    data: `lqa:${q}:${i}`,
  }));
  if (question.multi) buttons.push({ label: T.READY[lang], data: `lqd:${q}` });
  return {
    screen: "quiz",
    text: [head, "", question.text, ...(question.multi ? ["", T.MULTI[lang]] : [])].join("\n"),
    buttons,
  };
}

/** Почему тест сейчас не начать: текст для ученика. */
function gateText(gate: QuizGateState, waitMin: number | null, lang: CardLang): string {
  if (gate === "paused") return T.PAUSED[lang];
  if (gate === "limit") return T.LIMIT[lang];
  return fill(T.WAIT[lang], { min: waitMin ?? 1 });
}

/**
 * Ход теста. null — данные не про тест урока. Нажатие без начатого теста (старая
 * кнопка, повтор после сдачи) ничего не шлёт.
 */
export async function lessonQuizTurn(
  db: V4Db,
  input: TurnInput,
  data: string,
  now?: Date,
): Promise<ShopTurnResult | null> {
  const memory = input.memory;
  const lang = cardLang(await spokenLang(db, input));
  const start = /^lq:([0-9a-f-]{36})$/i.exec(data);
  const step = /^lq([ad]):(\d{1,2})(?::(\d{1,2}))?$/.exec(data);
  if (!start && !step) return null;
  const buyerId = await buyerOf(db, input);
  const lessonId = start ? start[1]!.toLowerCase() : memory.lessonQuiz?.l;
  if (!lessonId) return quiet(memory);
  const read = await buyerLessonQuiz(db, {
    botId: input.botId,
    buyerId,
    lessonId,
    ...(now ? { now } : {}),
  });
  if (read.state !== "ok") {
    delete memory.lessonQuiz;
    return show(input.channel, memory, textCard(T.UNAVAILABLE[lang], [allLessons(lang)]));
  }
  const pub = publicQuiz(read.quiz);

  if (start) {
    // Как v3: пройденный тест не пересдаётся, лимит и пауза видны до первого вопроса.
    if (read.passed) {
      delete memory.lessonQuiz;
      return show(
        input.channel,
        memory,
        textCard(T.ALREADY[lang], [toLesson(lang, lessonId), allLessons(lang)]),
      );
    }
    if (read.gate !== "ok") {
      delete memory.lessonQuiz;
      return show(
        input.channel,
        memory,
        textCard(gateText(read.gate, read.waitMin, lang), [toLesson(lang, lessonId)]),
      );
    }
    memory.lessonQuiz = { l: lessonId, n: read.attempts, q: 0, a: [], s: [] };
    return show(input.channel, memory, questionCard(pub, 0, [], lang));
  }

  const st = memory.lessonQuiz!;
  const q = Number(step![2]);
  const question = pub.questions[st.q];
  // Тест укоротили, пока ученик отвечал, — начать заново.
  if (!question) {
    delete memory.lessonQuiz;
    return show(
      input.channel,
      memory,
      textCard(T.CHANGED[lang], [{ label: T.BTN[lang], data: `lq:${lessonId}` }]),
    );
  }
  // Кнопка старого вопроса: показать текущий.
  if (q !== st.q) return show(input.channel, memory, questionCard(pub, st.q, st.s, lang));
  let chosen: number[];
  if (step![1] === "a") {
    const opt = Number(step![3]);
    if (!Number.isInteger(opt) || opt < 0 || opt >= question.options.length)
      return show(input.channel, memory, questionCard(pub, st.q, st.s, lang));
    if (question.multi) {
      const s = st.s.includes(opt)
        ? st.s.filter((n) => n !== opt)
        : [...st.s, opt].sort((a, b) => a - b);
      memory.lessonQuiz = { ...st, s };
      return show(input.channel, memory, questionCard(pub, st.q, s, lang));
    }
    chosen = [opt];
  } else {
    if (!question.multi || st.s.length === 0)
      return show(input.channel, memory, questionCard(pub, st.q, st.s, lang));
    chosen = st.s;
  }
  const answers = [...st.a.slice(0, st.q), chosen];
  if (st.q + 1 < pub.questions.length) {
    memory.lessonQuiz = { ...st, q: st.q + 1, a: answers, s: [] };
    return show(input.channel, memory, questionCard(pub, st.q + 1, [], lang));
  }
  delete memory.lessonQuiz;
  if (!answersFit(read.quiz, answers))
    return show(
      input.channel,
      memory,
      textCard(T.CHANGED[lang], [{ label: T.BTN[lang], data: `lq:${lessonId}` }]),
    );
  const grade = gradeQuiz(read.quiz, answers);
  const r = await submitLessonQuiz(db, {
    botId: input.botId,
    buyerId,
    lessonId,
    score: grade.score,
    total: grade.total,
    expected: st.n,
    by: `chat:${input.channel}`,
    ...(now ? { now } : {}),
  });
  if (!r.ok) {
    // stale — эти ответы уже приняты (двойное нажатие, повтор события): молчим.
    if (r.reason === "stale") return quiet(memory);
    const text =
      r.reason === "paused" || r.reason === "limit" || r.reason === "pause"
        ? gateText(r.reason, r.waitMin ?? null, lang)
        : r.reason === "bad_answers"
          ? T.CHANGED[lang]
          : T.UNAVAILABLE[lang];
    return show(input.channel, memory, textCard(text, [toLesson(lang, lessonId)]));
  }
  if (r.passed) {
    const buttons: CardButton[] = [];
    if (r.nextLesson) buttons.push({ label: T.NEXT_LESSON[lang], data: `lesson:${r.nextLesson}` });
    buttons.push(allLessons(lang));
    return show(
      input.channel,
      memory,
      textCard(fill(T.PASSED[lang], { score: r.score, total: r.total }), buttons),
    );
  }
  const lines = [fill(T.FAILED[lang], { score: r.score, total: r.total, pass: r.pass })];
  if (r.attemptsLeft !== null) lines.push(fill(T.LEFT[lang], { n: r.attemptsLeft }));
  const buttons: CardButton[] = [];
  if (r.attemptsLeft !== 0) buttons.push({ label: T.AGAIN[lang], data: `lq:${lessonId}` });
  buttons.push(toLesson(lang, lessonId));
  return show(input.channel, memory, textCard(lines.join(" "), buttons));
}
