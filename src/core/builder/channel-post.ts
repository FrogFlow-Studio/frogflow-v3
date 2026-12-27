import type { BotSpec } from "./spec";
import type { MailBody } from "./mail";
import { parseMarkup, type Mark } from "./spec/markup";

/**
 * Запись в канал из той же рассылки. Канал читают все сразу, поэтому клиента по имени назвать
 * нельзя, а кнопка с шагом превращается в ссылку на бота: Telegram не даёт боту писать первым.
 */
export const CHANNEL = /^(@[A-Za-z][A-Za-z0-9_]{3,31}|-100\d{5,15})$/;

export type PostIssue = "text" | "long" | "vars" | "link" | "bot";

/** Код ссылки, которая начинает разговор с этого шага. Начало бота открывается и без кода. */
export const codeFor = (spec: BotSpec, step: string): string | null =>
  step === spec.start
    ? ""
    : (Object.entries(spec.links ?? {}).find(([, l]) => l.go === step)?.[0] ?? null);

export interface Post {
  text: string;
  marks: Mark[];
  buttons: Array<{ text: string; url: string }>;
}

export function channelPost(
  spec: BotSpec,
  mail: Pick<MailBody, "text" | "media" | "buttons">,
  bot: string | undefined,
): { ok: true; post: Post } | { ok: false; issue: PostIssue } {
  const no = (issue: PostIssue) => ({ ok: false as const, issue });
  const main = spec.bot.defaultLanguage;
  const src = mail.text[main]?.trim();
  if (!src) return no("text");
  if (/\{[a-z_][\w.]*\}/i.test(src)) return no("vars");
  const { text, marks } = parseMarkup(src);
  if (text.length > (mail.media ? 1024 : 4096)) return no("long");
  const buttons: Post["buttons"] = [];
  for (const b of mail.buttons ?? []) {
    const label = b.text[main]?.trim();
    if (!label) return no("text");
    if (/\{[a-z_][\w.]*\}/i.test(label)) return no("vars");
    if (b.url) buttons.push({ text: label, url: b.url });
    else {
      if (!bot) return no("bot");
      const code = codeFor(spec, b.go ?? spec.start);
      if (code === null) return no("link");
      buttons.push({ text: label, url: `https://t.me/${bot}${code ? `?start=${code}` : ""}` });
    }
  }
  return { ok: true, post: { text, marks, buttons } };
}
