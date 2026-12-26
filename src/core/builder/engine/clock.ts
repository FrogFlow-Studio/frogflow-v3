import type { Lang } from "@/core/builder/spec";
import type { Row } from "./types";

/** Казахстан: пояс, если владелец не выбрал другой. */
export const DEFAULT_OFFSET = "+05:00";

export function offsetMinutes(offset: string = DEFAULT_OFFSET): number {
  const m = /^([+-])(\d\d):(\d\d)$/.exec(offset);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 300;
}

const pad = (n: number) => String(n).padStart(2, "0");
const day = (d: Date) => `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;

/** Местное время «10:00» в этот день, а с weekday — в ближайший такой день недели, не раньше from. */
export function clockAfter(
  from: Date,
  offset: string | undefined,
  time: string | undefined,
  weekday?: number,
): Date {
  if (!time) return from;
  const shift = offsetMinutes(offset) * 60_000;
  const [h, m] = time.split(":").map(Number);
  const at = new Date(from.getTime() + shift);
  at.setUTCHours(h!, m, 0, 0);
  while (at.getTime() - shift < from.getTime() || (weekday && (at.getUTCDay() || 7) !== weekday))
    at.setUTCDate(at.getUTCDate() + 1);
  return new Date(at.getTime() - shift);
}

/** Число месяца по времени владельца. */
export const localDay = (at: Date, offset: string | undefined) =>
  new Date(at.getTime() + offsetMinutes(offset) * 60_000).getUTCDate();

/** Сегодня у владельца: 2026-12-31. */
export const isoToday = (at: Date, offset: string | undefined): string =>
  new Date(at.getTime() + offsetMinutes(offset) * 60_000).toISOString().slice(0, 10);

/** Следующий раз строго после now. Пропущенные разы не копятся. dayOfMonth 31 в феврале — последний день. */
export function nextRepeat(
  at: Date,
  every: "day" | "week" | "month",
  now: Date,
  offset: string | undefined,
  dayOfMonth: number,
): Date {
  if (every !== "month") {
    const step = (every === "day" ? 1 : 7) * 24 * 3600_000;
    const missed = Math.max(0, Math.floor((now.getTime() - at.getTime()) / step));
    return new Date(at.getTime() + (missed + 1) * step);
  }
  const shift = offsetMinutes(offset) * 60_000;
  const local = new Date(at.getTime() + shift);
  do {
    local.setUTCDate(1);
    local.setUTCMonth(local.getUTCMonth() + 1);
    const last = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0));
    local.setUTCDate(Math.min(dayOfMonth, last.getUTCDate()));
  } while (local.getTime() - shift <= now.getTime());
  return new Date(local.getTime() - shift);
}

/** Дни недели словами: свои, потому что набор языков в среде исполнения бывает разный. */
const WEEKDAYS: Record<Lang, string[]> = {
  ru: ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"],
  kk: ["жексенбі", "дүйсенбі", "сейсенбі", "сәрсенбі", "бейсенбі", "жұма", "сенбі"],
  uz: ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  ky: ["жекшемби", "дүйшөмбү", "шейшемби", "шаршемби", "бейшемби", "жума", "ишемби"],
};

/**
 * Встроенная переменная {now}: date, tomorrow, time, weekday словами; для условий ещё clock
 * (час и минуты числом: 9:30 это 930) и day (1 — понедельник, 7 — воскресенье).
 */
export function nowVar(at: Date, offset: string | undefined, lang: Lang): Row {
  const local = new Date(at.getTime() + offsetMinutes(offset) * 60_000);
  const next = new Date(local.getTime() + 24 * 3600_000);
  return {
    date: day(local),
    tomorrow: day(next),
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
    weekday: WEEKDAYS[lang][local.getUTCDay()]!,
    clock: local.getUTCHours() * 100 + local.getUTCMinutes(),
    day: local.getUTCDay() || 7,
  };
}

/** Смещение часового пояса вида "+05:00". */
export function utcOffset(tz: string, at = new Date()): string {
  const name = new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  return /[+-]\d{2}:\d{2}/.exec(name ?? "")?.[0] ?? "+00:00";
}
