/**
 * Цикл обучения консультанта по прайсу (этап 6 переделки, 19.12).
 *
 * Раз в неделю (понедельник, с 10:00 по поясу магазина) смотрим разговоры,
 * которые бот передал менеджеру за неделю: что ответил живой человек — то и
 * есть лучший образец. Пары «покупатель написал → менеджер ответил» уходят в
 * банк примеров неодобренными (examples.ts), продавцу — одно сообщение, что
 * их можно посмотреть. В работу идёт только одобренное. Включается настройкой
 * consultant_learning = "on" (галочка в панели продавца).
 *
 * Здесь — чистая часть без канала: когда запускать, как разобрать сообщения
 * переписки на «покупатель / менеджер / бот», текст продавцу на его языке.
 */
import type { Locale } from "@/core/i18n/locale";
import type { ExportLine } from "./examples";

export const LEARNING_SETTING_KEY = "consultant_learning";
export const LEARNING_WEEK_KEY = "consultant_learning_week";
/** Сколько разговоров смотреть за неделю: каждый — запрос переписки в Zernio. */
export const LEARNING_MAX_DIALOGS = 20;
export const LEARNING_HOUR = 10;
const WEEK_MS = 7 * 86_400_000;

/** Неделя по поясу магазина («2026-W51») и пора ли запускать: понедельник, с 10:00. */
export function learningWeek(
  now: Date,
  timeZone: string,
): { week: string; due: boolean; since: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "numeric",
      hour12: false,
      weekday: "short",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const y = Number(parts.year);
  const m = Number(parts.month);
  const d = Number(parts.day);
  const hour = Number(parts.hour) % 24;
  // ISO-неделя: четверг этой недели определяет год.
  const date = new Date(Date.UTC(y, m - 1, d));
  const dow = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dow + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const week =
    1 +
    Math.round(
      ((date.getTime() - firstThursday.getTime()) / 86_400_000 -
        3 +
        ((firstThursday.getUTCDay() + 6) % 7)) /
        7,
    );
  return {
    week: `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`,
    due: parts.weekday === "Mon" && hour >= LEARNING_HOUR,
    since: new Date(now.getTime() - WEEK_MS).toISOString(),
  };
}

/** Сообщение переписки в том виде, в каком его отдаёт канал. */
export type DialogMessage = {
  incoming: boolean;
  /** Написал человек (менеджер), а не бот, рассылка или сценарий. */
  person: boolean;
  scenario: boolean;
  text: string;
  at: string | null;
};

/** Переписка одного разговора → строки для examplesFromExport. */
export function dialogLines(dialog: number, messages: readonly DialogMessage[]): ExportLine[] {
  return messages.map((m) => ({
    dialog,
    at: m.at,
    who: m.incoming ? "customer" : m.scenario ? "scenario" : m.person ? "manager" : "bot",
    text: m.text,
  }));
}

const NOTICE: Record<Locale, (n: number) => string> = {
  ru: (n) =>
    `🧠 Консультант: новых ответов менеджеров за неделю: ${n}. Посмотрите их в панели, в карточке «Обучение консультанта»: одобренные бот возьмёт за образец тона и длины ответа.`,
  kk: (n) =>
    `🧠 Кеңесші: апта ішіндегі менеджерлердің жаңа жауаптары: ${n}. Оларды панельдегі «Кеңесшіні оқыту» карточкасынан қараңыз: мақұлданғандарын бот жауаптың үні мен ұзындығына үлгі етеді.`,
  en: (n) =>
    `🧠 Consultant: new manager replies this week: ${n}. Review them in the panel, in the “Consultant learning” card: the bot will use the approved ones as a model for tone and length.`,
  uz: (n) =>
    `🧠 Maslahatchi: haftalik yangi menejer javoblari: ${n}. Ularni paneldagi «Maslahatchini o‘qitish» kartasida ko‘ring: tasdiqlanganlarini bot javob ohangi va uzunligi uchun namuna qiladi.`,
};

/** Продавцу: сколько новых пар ждут одобрения. */
export const learningNotice = (locale: Locale, added: number): string => NOTICE[locale](added);
