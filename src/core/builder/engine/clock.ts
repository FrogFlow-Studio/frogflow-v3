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
