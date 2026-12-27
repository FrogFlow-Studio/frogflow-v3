import { QUESTION_MAX, ROWS_CHARS, ROWS_MAX } from "../../ai/ask";
import { rowWords, withCalc } from "../../spec/cells";
import { SYSTEM } from "../i18n";
import type { Block, BlockContext, OutButton } from "../types";

/**
 * ai.answer — ответ на вопрос клиента по данным владельца. Модель зовёт движок после сохранения
 * разговора. Ответа в данных нет, ИИ закрыт или промолчал — вопрос уходит продавцу, а клиент в
 * запасной шаг, к человеку.
 */

/** Последние вопросы и ответы: «а сколько это стоит?» без них не понять. */
const TALK = "_talk";
const TALK_MAX = 3;

type Text = Parameters<BlockContext["t"]>[0];

function talkOf(ctx: BlockContext): Array<[string, string]> {
  const { step, talk } = readTalk(ctx.conv.vars[TALK]);
  return step === ctx.step ? talk : [];
}
function readTalk(raw: unknown): { step: string; talk: Array<[string, string]> } {
  try {
    const v = JSON.parse(String(raw)) as { step: string; talk: Array<[string, string]> };
    return Array.isArray(v.talk) ? v : { step: "", talk: [] };
  } catch {
    return { step: "", talk: [] };
  }
}

/** Строки таблиц словами. Не поместилось — говорим об этом модели, а не молча режем. */
async function rowsText(ctx: BlockContext): Promise<{ rows: string; cut: boolean }> {
  const out: string[] = [];
  let left = ROWS_MAX;
  let chars = 0;
  for (const key of (ctx.params.tables as string[] | undefined) ?? []) {
    const table = ctx.tables[key];
    if (!table) continue;
    out.push(`[${ctx.t(table.label)}]`);
    const fields = Object.entries(table.fields).filter(
      ([, f]) => !["photo", "file"].includes(f.type),
    );
    const page = await ctx.store.listRecords(key, { offset: 0, limit: left + 1 });
    for (const { row } of page) {
      const words = rowWords(table, withCalc(table, row), ctx.conv.lang);
      const line = fields
        .flatMap(([id, f]) => {
          const v = words[id];
          return v === null || v === undefined || v === "" ? [] : [`${ctx.t(f.label)}: ${v}`];
        })
        .join("; ");
      if (!line) continue;
      if (left <= 0 || chars + line.length > ROWS_CHARS) return { rows: out.join("\n"), cut: true };
      out.push(line);
      chars += line.length;
      left--;
    }
  }
  return { rows: out.join("\n"), cut: false };
}

function buttons(ctx: BlockContext): OutButton[] {
  return [
    { text: ctx.t(SYSTEM.noMoreQuestions), data: ctx.callback("done") },
    { text: ctx.t(SYSTEM.askHuman), data: ctx.callback("human") },
  ];
}

export const aiAnswer: Block = {
  async run(ctx, input) {
    const { conv, effects, params } = ctx;
    const toHuman = (question: string) => {
      delete conv.vars[TALK];
      if (question)
        effects.ownerNotes.push({
          text: ctx.owner.aiUnsure(ctx.who, question.slice(0, 1000)),
          about: "chat",
        });
      return "fail" as const;
    };
    const ask = async (question: string) => {
      const { rows, cut } = await rowsText(ctx);
      const asked = ctx.askAi({
        job: "answer",
        question: question.slice(-QUESTION_MAX),
        facts: String(params.facts ?? ""),
        rows,
        cut,
        talk: talkOf(ctx),
        lang: conv.lang,
      });
      return asked ? ("wait" as const) : toHuman(question);
    };

    if (input?.kind === "ai") {
      const { reply, question = "" } = input;
      if (!reply.ok) return toHuman(question);
      conv.vars[TALK] = JSON.stringify({
        step: ctx.step,
        talk: [...talkOf(ctx), [question.slice(0, 300), reply.text.slice(0, 500)]].slice(-TALK_MAX),
      });
      effects.messages.push({ chatId: conv.chatId, text: reply.text, buttons: buttons(ctx) });
      return "wait";
    }
    if (input?.kind === "callback") {
      const what = input.data.split(":").at(-1);
      if (what === "done") {
        delete conv.vars[TALK];
        return "next";
      }
      // Клиент просит человека сам: вопрос владелец увидит в переписке.
      if (what === "human") return toHuman("");
      return "wait";
    }
    if (input?.kind === "text") {
      const text = input.text.trim();
      if (!text) {
        // Стикер или фото посреди ожидания: прежний вопрос остаётся в силе.
        if (!ctx.keepAsk())
          effects.messages.push({ chatId: conv.chatId, text: ctx.t(SYSTEM.askByText) });
        return "wait";
      }
      // Вопрос часто пишут кусками: дописанное складываем с тем, на что ещё не ответили.
      return ask([ctx.asking, text].filter(Boolean).join("\n"));
    }
    if (ctx.asked) return ask(ctx.asked);
    effects.messages.push({
      chatId: conv.chatId,
      text: ctx.t((params.text as Text | undefined) ?? SYSTEM.askAnything),
    });
    return "wait";
  },
};
