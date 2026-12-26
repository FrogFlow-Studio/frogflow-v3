import type { Lang } from "@/core/builder/spec";
import type { Block, BlockContext, Inbound, Row } from "../types";

/**
 * Блок «quiz.run»: квиз или тест с баллами и итогом по диапазону баллов.
 *
 * params:
 *   questions  [{ text: {ru,...}, options: [{ text: {ru,...}, score?: number }] }]
 *   results    [{ min: number, key: string, text: {ru,...} }] — берётся итог с наибольшим min ≤ баллов
 *   table      куда записать прохождение (необязательно)
 *   saveAs     переменная итога, по умолчанию "quiz"
 *
 * Итог: переменная quiz = { score, max, result, answers } и, если задана table, строка в ней.
 * Нажатие кнопки старого вопроса (сообщение выше в чате) игнорируется: номер вопроса в data кнопки.
 */

type Text = Partial<Record<Lang, string>>;
interface Option {
  text: Text;
  score: number;
}
interface Question {
  text: Text;
  options: Option[];
}
interface Result {
  min: number;
  key: string;
  text?: Text;
}
interface Progress {
  q: number;
  score: number;
  answers: number[];
}

const T = {
  useButtons: {
    ru: "Пожалуйста, выберите ответ кнопкой.",
    kk: "Жауапты батырма арқылы таңдаңыз.",
    uz: "Iltimos, javobni tugma orqali tanlang.",
    en: "Please choose an answer with the buttons.",
    ky: "Жоопту баскыч аркылуу тандаңыз.",
  },
  empty: {
    ru: "Квиз пока не готов.",
    kk: "Квиз әлі дайын емес.",
    uz: "Viktorina hali tayyor emas.",
    en: "The quiz is not ready yet.",
    ky: "Квиз азырынча даяр эмес.",
  },
  progress: { ru: "Вопрос", kk: "Сұрақ", uz: "Savol", en: "Question", ky: "Суроо" },
};

const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((s) => typeof s === "string");

function params(ctx: BlockContext) {
  const p = ctx.params;
  const questions: Question[] = Array.isArray(p.questions)
    ? p.questions.flatMap((q: unknown) => {
        if (typeof q !== "object" || q === null) return [];
        const { text, options } = q as { text?: unknown; options?: unknown };
        if (!isText(text) || !Array.isArray(options)) return [];
        const opts = options.flatMap((o: unknown) => {
          if (typeof o !== "object" || o === null) return [];
          const { text: ot, score } = o as { text?: unknown; score?: unknown };
          if (!isText(ot)) return [];
          return [
            { text: ot, score: typeof score === "number" && Number.isFinite(score) ? score : 0 },
          ];
        });
        return opts.length ? [{ text, options: opts }] : [];
      })
    : [];
  const results: Result[] = Array.isArray(p.results)
    ? p.results
        .flatMap((r: unknown) => {
          if (typeof r !== "object" || r === null) return [];
          const { min, key, text } = r as { min?: unknown; key?: unknown; text?: unknown };
          if (typeof min !== "number" || typeof key !== "string") return [];
          return [{ min, key, ...(isText(text) ? { text } : {}) }];
        })
        .sort((a, b) => b.min - a.min)
    : [];
  return {
    questions,
    results,
    table: typeof p.table === "string" && p.table ? p.table : null,
    saveAs: typeof p.saveAs === "string" && p.saveAs ? p.saveAs : "quiz",
  };
}

const KEY = "_quiz";

function read(ctx: BlockContext): Progress | null {
  const raw = ctx.conv.vars[KEY];
  if (typeof raw !== "string") return null;
  try {
    const v = JSON.parse(raw) as Progress;
    return Number.isInteger(v.q) && Array.isArray(v.answers) ? v : null;
  } catch {
    return null;
  }
}

function ask(ctx: BlockContext, qs: Question[], pr: Progress) {
  const q = qs[pr.q]!;
  ctx.conv.vars[KEY] = JSON.stringify(pr);
  ctx.effects.messages.push({
    chatId: ctx.conv.chatId,
    text: `${ctx.t(T.progress)} ${pr.q + 1}/${qs.length}\n${ctx.t(q.text)}`,
    buttons: q.options.map((o, i) => ({
      text: ctx.t(o.text),
      data: ctx.callback(`a:${pr.q}:${i}`),
    })),
  });
  return "wait" as const;
}

function finish(ctx: BlockContext, p: ReturnType<typeof params>, pr: Progress) {
  delete ctx.conv.vars[KEY];
  const max = p.questions.reduce((s, q) => s + Math.max(...q.options.map((o) => o.score)), 0);
  const res = p.results.find((r) => pr.score >= r.min) ?? null;
  const out: Row = {
    score: pr.score,
    max,
    result: res?.key ?? null,
    result_text: res?.text ? ctx.t(res.text) : null,
    answers: pr.answers.join(","),
  };
  ctx.conv.vars[p.saveAs] = out;
  if (p.table) ctx.effects.rows.push({ table: p.table, row: { ...out, chat_id: ctx.conv.chatId } });
  return "next" as const;
}

export const quizRun: Block = {
  run(ctx: BlockContext, input?: Inbound) {
    const p = params(ctx);
    if (!p.questions.length) {
      ctx.effects.messages.push({ chatId: ctx.conv.chatId, text: ctx.t(T.empty) });
      return Promise.resolve("fail" as const);
    }
    const pr = read(ctx);
    if (!input || !pr)
      return Promise.resolve(ask(ctx, p.questions, { q: 0, score: 0, answers: [] }));
    if (input.kind !== "callback") {
      ctx.effects.messages.push({ chatId: ctx.conv.chatId, text: ctx.t(T.useButtons) });
      return Promise.resolve("wait" as const);
    }
    const [cmd, qs, os] = input.data.split(":").slice(2);
    const qi = Number(qs);
    const oi = Number(os);
    const option = p.questions[pr.q]?.options[oi];
    // Старая кнопка или чужие данные: ничего не меняем, ответа нет.
    if (cmd !== "a" || qi !== pr.q || !option) return Promise.resolve("wait" as const);
    const next: Progress = {
      q: pr.q + 1,
      score: pr.score + option.score,
      answers: [...pr.answers, oi],
    };
    if (next.q >= p.questions.length) return Promise.resolve(finish(ctx, p, next));
    return Promise.resolve(ask(ctx, p.questions, next));
  },
};
