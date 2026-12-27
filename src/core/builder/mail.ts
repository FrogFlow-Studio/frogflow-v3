import { z } from "zod/v4";
import { offsetMinutes } from "./engine/clock";
import type { Vars } from "./engine";
import { Id, Lang, LocalText, Media, type BotSpec } from "./spec";

/** Рассылка по клиентам «Своего бота»: чистая часть, общая у сервера и экрана. */

export const MAIL_BUTTONS_MAX = 6;
/** Подпись к файлу у Telegram не длиннее 1024, текст — 4096. */
export const MAIL_TEXT_MAX = 4096;

export const MailFilter = z.object({
  tag: Id.optional(),
  bought: z.enum(["yes", "no"]).optional(),
  lang: Lang.optional(),
  seen: z
    .object({ days: z.number().int().min(1).max(3650), than: z.enum(["less", "more"]) })
    .optional(),
  source: z
    .string()
    .regex(/^[A-Za-z0-9_-]{0,64}$/)
    .optional(),
});

const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** То, что пишет владелец. */
export const MailBody = z.object({
  text: LocalText,
  media: Media.optional(),
  buttons: z
    .array(
      z.object({
        text: LocalText,
        /** Шаг бота или внешняя ссылка: одно из двух. */
        go: Id.optional(),
        url: z.url({ protocol: /^(https?|tg)$/ }).optional(),
      }),
    )
    .max(MAIL_BUTTONS_MAX)
    .optional(),
  filter: MailFilter,
  /** Местное время «2026-12-31T10:00»; нет — сразу. */
  at: z
    .string()
    .regex(/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  /** at — по часам клиента, а не магазина. */
  byClient: z.boolean().optional(),
  /** Ночью не писать: сообщение подождёт утра. */
  quiet: z.object({ from: Clock, to: Clock }).optional(),
});
export type MailBody = z.infer<typeof MailBody>;

/**
 * draft — пишут; scheduled — ждёт своего часа; filling — собираем получателей; sending — уходит;
 * done и canceled — конец.
 */
export type MailStatus = "draft" | "scheduled" | "filling" | "sending" | "done" | "canceled";

export interface Mail extends MailBody {
  id: string;
  rev: number;
  status: MailStatus;
  by?: string;
  created: string;
  started?: string;
  finished?: string;
  /** До какого клиента собрали список. */
  cursor?: string;
  /** Кто собирает сейчас и до какого времени. */
  lease?: string;
  total: number;
  sent: number;
  /** Остановили бота или удалили Telegram. */
  blocked: number;
  /** Telegram точно не принял. */
  failed: number;
  /** Отписались или заблокированы, пока рассылка шла. */
  skipped: number;
}

export type MailIssue = "text" | "long" | "button" | "url" | "step" | "past" | "media";

/** Почему рассылку нельзя отправить. now и offset — чтобы не назначить на прошлое. */
export function mailIssues(m: MailBody, spec: BotSpec, now: Date, offset: string): MailIssue[] {
  const out = new Set<MailIssue>();
  const main = m.text[spec.bot.defaultLanguage]?.trim();
  if (!main) out.add("text");
  const limit = m.media ? 1024 : MAIL_TEXT_MAX;
  if (Object.values(m.text).some((v) => v.length > limit)) out.add("long");
  for (const b of m.buttons ?? []) {
    if (!b.text[spec.bot.defaultLanguage]?.trim()) out.add("button");
    if (b.url === undefined && b.go === undefined) out.add("url");
    if (b.go !== undefined && !Object.hasOwn(spec.steps, b.go)) out.add("step");
  }
  if (m.media && (m.media.kind === "voice" || m.media.kind === "video_note")) out.add("media");
  // По часам клиента: где-то это время ещё впереди, но назначать на вчера всё равно нельзя.
  if (m.at && localToUtc(m.at, offset).getTime() < now.getTime() - 60_000) out.add("past");
  return [...out];
}

export const localToUtc = (local: string, offset: string): Date =>
  new Date(Date.parse(`${local}:00Z`) - offsetMinutes(offset) * 60_000);

/** Страны с одним часовым поясом: код телефона → пояс. Россия, США и подобные сюда не входят. */
const ZONES: Array<[RegExp, string]> = [
  [/^\+?77/, "+05:00"],
  [/^\+?998/, "+05:00"],
  [/^\+?996/, "+06:00"],
  [/^\+?992/, "+05:00"],
  [/^\+?993/, "+05:00"],
  [/^\+?995/, "+04:00"],
  [/^\+?374/, "+04:00"],
  [/^\+?994/, "+04:00"],
  [/^\+?375/, "+03:00"],
  [/^\+?971/, "+04:00"],
  [/^\+?90/, "+03:00"],
];
/** Самый восточный пояс из известных: по нему решаем, когда начинать. */
export const EASTMOST = "+06:00";

/**
 * Часовой пояс клиента. Telegram его не сообщает, поэтому узнаём по стране номера телефона,
 * который клиент оставил боту. Номера нет или в стране поясов несколько — пояс магазина.
 */
export function clientOffset(vars: Vars, shop: string): string {
  for (const [name, v] of Object.entries(vars)) {
    if (name.startsWith("_") || typeof v !== "string" || !/^\+\d{10,15}$/.test(v)) continue;
    const hit = ZONES.find(([re]) => re.test(v));
    if (hit) return hit[1];
  }
  return shop;
}

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

/** Сдвинуть на конец тихих часов, если момент попал в них. */
export function afterQuiet(at: Date, quiet: Mail["quiet"], offset: string): Date {
  if (!quiet) return at;
  const [from, to] = [minutes(quiet.from), minutes(quiet.to)];
  if (from === to) return at;
  const local = new Date(at.getTime() + offsetMinutes(offset) * 60_000);
  const cur = local.getUTCHours() * 60 + local.getUTCMinutes();
  const inside = from < to ? cur >= from && cur < to : cur >= from || cur < to;
  if (!inside) return at;
  const wait = (to - cur + 1440) % 1440;
  return new Date(at.getTime() + wait * 60_000 - local.getUTCSeconds() * 1000);
}

/** Когда рассылка должна уйти этому клиенту. */
export function dueFor(m: MailBody, now: Date, shop: string, client: string): Date {
  const planned = m.at ? localToUtc(m.at, m.byClient ? client : shop) : now;
  return afterQuiet(planned < now ? now : planned, m.quiet, client);
}

/** Когда начинать собирать получателей: чуть раньше самого первого сообщения. */
export function startsAt(m: MailBody, shop: string): Date | null {
  if (!m.at) return null;
  const zones = m.byClient ? [shop, EASTMOST] : [shop];
  const first = Math.min(...zones.map((z) => localToUtc(m.at!, z).getTime()));
  return new Date(first - 5 * 60_000);
}

/** Ключ задачи одного получателя: второй такой же не заведётся. */
export const mailJobPrefix = (id: string) => `mail:${id}:`;
export const MAIL_STEP = "!mail";

/** Данные кнопки рассылки: ml:<рассылка>:<номер кнопки> или ml:<рассылка>:off. */
export const mailButton = (id: string, n: number | "off") => `ml:${id}:${n}`;
export const parseMailButton = (data: string): { id: string; n: number | "off" } | null => {
  const m = /^ml:([a-z0-9]{6,20}):(\d|off)$/.exec(data);
  return m && { id: m[1]!, n: m[2] === "off" ? "off" : Number(m[2]) };
};
