import type { BotSpec, Lang, LocalText } from "../spec";
import { parseMarkup, shield } from "../spec/markup";
import { render } from "./template";
import type { OutMessage } from "./types";
import { findWord } from "./words";

/**
 * Бот в группе: приветствие новичка и ответы на слова. Разговора здесь нет, поэтому известно
 * только имя: ответы, номера и оплаты клиента в группу не попадают.
 */
const pick = (spec: BotSpec, code?: string): Lang => {
  const short = code?.slice(0, 2) as Lang | undefined;
  return short && spec.bot.languages.includes(short) ? short : spec.bot.defaultLanguage;
};

/** Нет текста на языке человека — на основном языке бота. */
const translate = (spec: BotSpec, text: LocalText, code?: string) =>
  text[pick(spec, code)] ?? text[spec.bot.defaultLanguage] ?? "";

export type GroupText = Pick<OutMessage, "text" | "marks">;
const said = (src: string, name: string): GroupText => {
  const { text, marks } = parseMarkup(render(src, { user: { name } }, shield));
  return { text, ...(marks.length ? { marks } : {}) };
};

export function helloText(
  spec: BotSpec,
  who: { name: string; lang?: string | undefined },
): GroupText | null {
  const hello = spec.group?.welcome;
  return hello ? said(translate(spec, hello, who.lang), who.name) : null;
}

/** Ответ на сообщение в группе; i — какой из ответов владельца сработал. */
export function groupAnswer(
  spec: BotSpec,
  text: string,
  who: { name: string; lang?: string | undefined },
): (GroupText & { i: number }) | null {
  const list = spec.group?.answers ?? [];
  const hit = list.length ? findWord(text, list) : undefined;
  return hit
    ? { i: list.indexOf(hit), ...said(translate(spec, hit.text, who.lang), who.name) }
    : null;
}
