import { quizAnswer } from "@/core/quiz/pure";
import { quizOf, quizPicks } from "../core/quiz";
import type { V4Db } from "../core/db";
import { CATALOG, WORD_TEXTS } from "./buyer-texts";
import type { CardChannel, CardLang, ShopCard } from "./card";
import { langKey, show } from "./turn/common";
import type { ShopMemory, ShopTurnResult } from "./turn/memory";

/**
 * Квиз-подбор в чате (126, модуль quiz), как в v3: вопросы кнопками (в Direct —
 * номером), теги ответов копятся в памяти хода, в конце — до трёх товаров кнопками.
 * Кнопка старого вопроса, когда покупатель уже дальше, показывает текущий вопрос.
 */
const WORDS = new Set([
  "подбор",
  "подобрать",
  "подобрать товар",
  "квиз",
  "таңдау",
  "тауар таңдау",
  "quiz",
  "help me choose",
  "tanlash",
  "mahsulot tanlash",
]);

export function isQuizWord(text: string): boolean {
  const t = text
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return WORDS.has(t);
}

type QuizInput = { botId: string; channel: CardChannel };

function questionCard(
  quiz: Awaited<ReturnType<typeof quizOf>>,
  q: number,
  lang: CardLang,
): ShopCard {
  const question = quiz.questions[q]!;
  return {
    screen: "quiz",
    text: [
      ...(q === 0 && quiz.intro ? [quiz.intro, ""] : []),
      WORD_TEXTS.QUIZ_STEP[lang]
        .replace("{n}", String(q + 1))
        .replace("{total}", String(quiz.questions.length)),
      question.text,
    ].join("\n"),
    buttons: question.options.map((o, i) => ({ label: o.label, data: `qz:${q}:${i}` })),
  };
}

/** null — квиза нет (не задан или пуст): ход идёт дальше, как без модуля. */
export async function quizTurn(
  db: V4Db,
  input: QuizInput,
  memory: ShopMemory,
  data: string,
): Promise<ShopTurnResult | null> {
  const quiz = await quizOf(db, input.botId);
  if (quiz.questions.length === 0) {
    delete memory.quiz;
    return null;
  }
  const lang = langKey(memory);
  if (data === "quiz") {
    memory.quiz = { q: 0, tags: [] };
    return show(input.channel, memory, questionCard(quiz, 0, lang));
  }
  const m = /^qz:(\d):(\d)$/.exec(data);
  if (!m) return null;
  const q = Number(m[1]);
  const cur = memory.quiz;
  // Ответ на первый вопрос начинает подбор заново; иначе — только текущий вопрос.
  if (q !== 0 && (!cur || cur.q !== q))
    return show(input.channel, memory, questionCard(quiz, cur?.q ?? 0, lang));
  const step = quizAnswer(quiz, cur?.tags ?? [], q, Number(m[2]));
  if (!step) return show(input.channel, memory, questionCard(quiz, cur?.q ?? 0, lang));
  if (!step.done) {
    memory.quiz = { q: step.next, tags: step.tags };
    return show(input.channel, memory, questionCard(quiz, step.next, lang));
  }
  delete memory.quiz;
  const picks = await quizPicks(db, input.botId, step.tags);
  if (picks.length === 0)
    return show(input.channel, memory, {
      screen: "catalog",
      text: WORD_TEXTS.QUIZ_NONE[lang],
      buttons: [
        { label: WORD_TEXTS.QUIZ_BTN[lang], data: "quiz" },
        { label: CATALOG[lang], data: "catalog" },
      ],
    });
  memory.found = picks.map((p) => p.id);
  memory.listedAt = Date.now();
  delete memory.listHinted;
  return show(input.channel, memory, {
    screen: "catalog",
    text: [WORD_TEXTS.QUIZ_FOUND[lang], ...picks.map((p, i) => `${i + 1}. ${p.title}`)].join("\n"),
    buttons: picks.map((p) => ({ label: p.title, data: `open:${p.id}` })),
  });
}
