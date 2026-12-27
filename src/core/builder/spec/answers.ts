import { parseDate, parseNumber, parsePhone } from "../engine/input";
import type { BotSpec, Step } from "./schema";

/**
 * Проверка ответа на вопрос (шаг ask). Одна и та же у бота в чате, у страницы с анкетой и в пробе.
 * Чистые функции: today — сегодняшний день владельца, «2026-12-31».
 */
export type AskStep = Extract<Step, { type: "ask" }>;
export type AskInput = AskStep["input"];

/** Почему ответ не подошёл: по этому слову бот подбирает фразу, n — число или образец в ней. */
export type AnswerIssue =
  | "text"
  | "button"
  | "number"
  | "phone"
  | "email"
  | "iin"
  | "date"
  | "time"
  | "period"
  | "rating"
  | "tooShort"
  | "tooLong"
  | "tooSmall"
  | "tooBig"
  | "tooEarly"
  | "tooLate"
  | "tooFew"
  | "tooMany"
  | "like"
  | "location"
  | "photo"
  | "file"
  | "voice"
  | "video";

export type Checked<T> =
  { ok: true; value: T } | { ok: false; issue: AnswerIssue; n?: string | number };

export type Period = { from: string; to: string; days: number };

const no = (issue: AnswerIssue, n?: string | number) =>
  ({ ok: false, issue, ...(n === undefined ? {} : { n }) }) as const;

/** Больше стольких фото в одном вопросе не ждём. */
export const MAX_PHOTOS = 10;

export const addDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** 2026-12-31 → 31.12.2026. */
export const humanDate = (iso: string): string => iso.split("-").reverse().join(".");

export const humanPeriod = (p: Pick<Period, "from" | "to">): string =>
  `${humanDate(p.from)} – ${humanDate(p.to)}`;

export function parseEmail(text: string): string | null {
  const v = text.trim().toLowerCase();
  return v.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>.]+(\.[^\s@,;<>.]+)*\.[a-z\p{L}]{2,}$/u.test(v)
    ? v
    : null;
}

/** ИИН Казахстана: дата рождения, век и контрольная цифра. */
export function parseIin(text: string): string | null {
  const v = text.replace(/[\s-]/g, "");
  if (!/^\d{12}$/.test(v)) return null;
  const century = Number(v[6]);
  if (century < 1 || century > 6) return null;
  const year = 1800 + Math.floor((century - 1) / 2) * 100 + Number(v.slice(0, 2));
  if (!parseDate(`${year}-${v.slice(2, 4)}-${v.slice(4, 6)}`)) return null;
  const sum = (shift: number) =>
    [...v.slice(0, 11)].reduce((s, d, i) => s + Number(d) * (((i + shift) % 11) + 1), 0) % 11;
  let check = sum(0);
  if (check === 10) check = sum(2);
  return check < 10 && check === Number(v[11]) ? v : null;
}

/** «9», «9:30», «09.30», «930» → «09:30». */
export function parseTime(text: string): string | null {
  const m = /^(\d{1,2})(?:[:.\-\s]?(\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2] ?? 0)];
  return h < 24 && min < 60
    ? `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`
    : null;
}

/** Две даты через тире, «по» или пробел. */
export function parsePeriod(text: string): { from: string; to: string } | null {
  const found = text.match(/\d{1,2}[./]\d{1,2}[./]\d{4}|\d{4}-\d{2}-\d{2}/g) ?? [];
  if (found.length !== 2) return null;
  const [from, to] = found.map(parseDate);
  return from && to && from <= to ? { from, to } : null;
}

/** Подходит ли под образец. 0 — цифра, A — буква, * — любой знак; пробелы и регистр не важны. */
export function fitsSample(text: string, like: string): boolean {
  const bare = (s: string) => [...s.replace(/\s/g, "")];
  const [said, want] = [bare(text), bare(like)];
  return (
    said.length === want.length &&
    want.every((w, i) => {
      const c = said[i]!;
      if (w === "0") return /\d/.test(c);
      if (w === "A" || w === "А") return /\p{L}/u.test(c);
      return w === "*" || w.toLowerCase() === c.toLowerCase();
    })
  );
}

function inDays(step: AskStep, day: string, today: string): Checked<string> {
  const { min, max } = step.check ?? {};
  if (min !== undefined && day < addDays(today, min))
    return no("tooEarly", humanDate(addDays(today, min)));
  if (max !== undefined && day > addDays(today, max))
    return no("tooLate", humanDate(addDays(today, max)));
  return { ok: true, value: day };
}

/** Можно ли выбрать этот день: календарь не показывает его кнопкой, если нельзя. */
export const dayAllowed = (step: AskStep, day: string, today: string): boolean =>
  inDays(step, day, today).ok;

export function checkPeriod(step: AskStep, from: string, to: string, today: string) {
  const first = inDays(step, from, today);
  if (!first.ok) return first;
  const last = inDays(step, to, today);
  if (!last.ok) return last;
  return { ok: true as const, value: { from, to, days: daysBetween(from, to) } };
}

/** Часы, которые предлагает вопрос о времени: с 9 до 21, если владелец не сказал иначе. */
export function timeSlots(step: AskStep): string[] {
  const from = Math.max(0, Math.floor(step.check?.min ?? 9));
  const to = Math.min(24, Math.ceil(step.check?.max ?? 21));
  const out: string[] = [];
  // Полчаса, пока кнопок не слишком много; весь день — по часу.
  const every = to - from > 14 ? 60 : 30;
  for (let m = from * 60; m <= to * 60 && m < 1440; m += every)
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  return out;
}

/** Сколько можно отметить галочек или прислать фото. */
export function countLimits(step: AskStep): { min: number; max: number } {
  const all = step.input === "photos" ? MAX_PHOTOS : (step.choices?.length ?? 0);
  return {
    min: Math.max(1, step.check?.min ?? 1),
    max: Math.min(all, step.check?.max ?? all),
  };
}

export function checkMany(step: AskStep, codes: string[]): Checked<Record<string, true>> {
  const picked = (step.choices ?? []).filter((c) => codes.includes(c.value));
  const { min, max } = countLimits(step);
  if (picked.length < min) return no("tooFew", min);
  if (picked.length > max) return no("tooMany", max);
  return { ok: true, value: Object.fromEntries(picked.map((c) => [c.value, true as const])) };
}

/** Ответ, написанный словами. */
export function checkText(
  step: AskStep,
  text: string,
  today: string,
): Checked<string | number | Period> {
  const { min, max, like } = step.check ?? {};
  switch (step.input) {
    case "text": {
      const v = text.trim();
      if (!v) return no("text");
      if (like) return fitsSample(v, like) ? { ok: true, value: v } : no("like", like);
      if (min !== undefined && v.length < min) return no("tooShort", min);
      if (max !== undefined && v.length > max) return no("tooLong", max);
      return { ok: true, value: v };
    }
    case "number": {
      const v = parseNumber(text);
      if (v === null) return no("number");
      if (min !== undefined && v < min) return no("tooSmall", min);
      if (max !== undefined && v > max) return no("tooBig", max);
      return { ok: true, value: v };
    }
    case "rating": {
      const v = parseNumber(text);
      const top = step.scale ?? 5;
      return v !== null && Number.isInteger(v) && v >= 1 && v <= top
        ? { ok: true, value: v }
        : no("rating", top);
    }
    case "phone": {
      const v = parsePhone(text);
      return v === null ? no("phone") : { ok: true, value: v };
    }
    case "email": {
      const v = parseEmail(text);
      return v === null ? no("email") : { ok: true, value: v };
    }
    case "iin": {
      const v = parseIin(text);
      return v === null ? no("iin") : { ok: true, value: v };
    }
    case "date": {
      const v = parseDate(text);
      return v === null ? no("date") : inDays(step, v, today);
    }
    case "period": {
      const v = parsePeriod(text);
      return v === null ? no("period") : checkPeriod(step, v.from, v.to, today);
    }
    case "time": {
      const v = parseTime(text);
      if (v === null) return no("time");
      const [h, m] = v.split(":").map(Number);
      const at = h! + m! / 60;
      if (min !== undefined && at < min) return no("tooEarly", parseTime(String(min)) ?? min);
      if (max !== undefined && at > max) return no("tooLate", parseTime(String(max)) ?? max);
      return { ok: true, value: v };
    }
    case "choice":
    case "many":
      return no("button");
    case "location":
      return no("location");
    case "photo":
    case "photos":
      return no("photo");
    case "file":
    case "voice":
    case "video":
      return no(step.input);
  }
}

/** Какие файлы подходят вопросу. */
export function acceptsFile(input: AskInput, kind: string): boolean {
  if (input === "photo" || input === "photos") return kind === "photo";
  if (input === "voice") return kind === "voice" || kind === "audio";
  if (input === "video") return kind === "video" || kind === "video_note";
  return input === "file";
}

/** На странице анкеты нельзя прислать файл или место: для них остаётся чат. */
const ON_PAGE: ReadonlySet<AskInput> = new Set<AskInput>([
  "text",
  "number",
  "phone",
  "email",
  "iin",
  "date",
  "time",
  "period",
  "choice",
  "many",
  "rating",
]);

/** Вопросы подряд сразу после шага form: их задаёт одна страница. */
export function formSteps(spec: BotSpec, id: string): Array<{ id: string; step: AskStep }> {
  const form = spec.steps[id];
  const out: Array<{ id: string; step: AskStep }> = [];
  let at = form?.type === "form" ? form.next : undefined;
  while (at !== undefined && !out.some((q) => q.id === at)) {
    const step: Step | undefined = Object.hasOwn(spec.steps, at) ? spec.steps[at] : undefined;
    // Собственный номер подтверждает только кнопка Telegram в чате.
    if (step?.type !== "ask" || !ON_PAGE.has(step.input) || step.own) break;
    out.push({ id: at, step });
    at = step.next;
  }
  return out;
}

/** Ответ, который вопрос точно примет: для проверочных разговоров и пробы. */
export function sampleAnswer(step: AskStep, today: string): string {
  const { min, max, like } = step.check ?? {};
  switch (step.input) {
    case "number":
      return String(Math.min(Math.max(2, min ?? 2), max ?? Infinity));
    case "rating":
      return "5";
    case "email":
      return "test@example.com";
    case "iin":
      return "900101300017";
    case "phone":
      return "+77010000000";
    case "date":
      return humanDate(addDays(today, Math.min(Math.max(1, min ?? 1), max ?? Infinity)));
    case "period": {
      const from = Math.min(Math.max(1, min ?? 1), max ?? Infinity);
      return humanPeriod({
        from: addDays(today, from),
        to: addDays(today, Math.min(from + 2, max ?? Infinity)),
      });
    }
    case "time":
      return timeSlots(step)[0] ?? "12:00";
    default:
      if (like) return like.replace(/[AА]/g, "А").replace(/\*/g, "1");
      return "Тест".padEnd(min ?? 0, "т").slice(0, max ?? undefined);
  }
}

/** Ответ для страницы анкеты, который она точно примет. */
export function samplePage(step: AskStep, today: string): string | string[] {
  const codes = (step.choices ?? []).map((c) => c.value);
  if (step.input === "many") return codes.slice(0, countLimits(step).min);
  return step.input === "choice" ? (codes[0] ?? "") : sampleAnswer(step, today.slice(0, 10));
}

/** Ответ со страницы анкеты: строка, у галочек — список кодов. */
export function checkPage(
  step: AskStep,
  said: unknown,
  today: string,
): Checked<string | number | Period | Record<string, true>> {
  if (step.input === "many")
    return checkMany(step, Array.isArray(said) ? said.filter((x) => typeof x === "string") : []);
  const text = typeof said === "string" || typeof said === "number" ? String(said) : "";
  if (step.input === "choice")
    return step.choices?.some((c) => c.value === text) ? { ok: true, value: text } : no("button");
  return checkText(step, text.slice(0, 4000), today);
}
