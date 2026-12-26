import type { Lang, LocalText } from "@/core/builder/spec";
import {
  addDays,
  dayAllowed,
  timeSlots,
  type AnswerIssue,
  type AskStep,
} from "@/core/builder/spec/answers";
import { SYSTEM } from "./i18n";
import type { OutButton } from "./types";

/** Как вопрос выглядит в чате: календарь, время, галочки, звёзды. Чистые функции. */

const PHRASE: Record<AnswerIssue, LocalText> = {
  text: SYSTEM.pressButton,
  button: SYSTEM.pressButton,
  number: SYSTEM.badNumber,
  phone: SYSTEM.badPhone,
  email: SYSTEM.badEmail,
  iin: SYSTEM.badIin,
  date: SYSTEM.badDate,
  time: SYSTEM.badTime,
  period: SYSTEM.badPeriod,
  rating: SYSTEM.badRating,
  tooShort: SYSTEM.tooShort,
  tooLong: SYSTEM.tooLong,
  tooSmall: SYSTEM.tooSmall,
  tooBig: SYSTEM.tooBig,
  tooEarly: SYSTEM.tooEarly,
  tooLate: SYSTEM.tooLate,
  tooFew: SYSTEM.tooFew,
  tooMany: SYSTEM.tooMany,
  like: SYSTEM.badLike,
  location: SYSTEM.needLocation,
  photo: SYSTEM.needPhoto,
  file: SYSTEM.needFile,
  voice: SYSTEM.needVoice,
  video: SYSTEM.needVideo,
};

/** Почему ответ не подошёл, словами бота. */
export const issueText = (issue: AnswerIssue, lang: Lang, n?: string | number): string =>
  (PHRASE[issue][lang] ?? "").replace("{n}", String(n ?? ""));

export const MONTHS: Record<Lang, string[]> = {
  ru: "Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь".split(" "),
  kk: "Қаңтар Ақпан Наурыз Сәуір Мамыр Маусым Шілде Тамыз Қыркүйек Қазан Қараша Желтоқсан".split(
    " ",
  ),
  uz: "Yanvar Fevral Mart Aprel May Iyun Iyul Avgust Sentabr Oktabr Noyabr Dekabr".split(" "),
  en: "January February March April May June July August September October November December".split(
    " ",
  ),
  ky: "Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь".split(" "),
};
export const WEEK: Record<Lang, string[]> = {
  ru: "Пн Вт Ср Чт Пт Сб Вс".split(" "),
  kk: "Дс Сс Ср Бс Жм Сб Жс".split(" "),
  uz: "Du Se Ch Pa Ju Sh Ya".split(" "),
  en: "Mo Tu We Th Fr Sa Su".split(" "),
  ky: "Дш Шш Шр Бш Жм Иш Жш".split(" "),
};

const NOTHING = "noop";
const row = (list: OutButton[]) => list.map((b, i) => ({ ...b, join: i > 0 }));

const shiftMonth = (month: string, n: number): string => {
  const at = new Date(`${month}-01T00:00:00Z`);
  at.setUTCMonth(at.getUTCMonth() + n);
  return at.toISOString().slice(0, 7);
};
const daysIn = (month: string): string[] => {
  const out: string[] = [];
  for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) out.push(d);
  return out;
};

/** Месяц, с которого открывать календарь: ближайший к сегодня, где есть что выбрать. */
export function firstMonth(step: AskStep, today: string): string {
  const { min, max } = step.check ?? {};
  const from = min === undefined ? today : addDays(today, Math.max(min, 0));
  const last = max === undefined ? null : addDays(today, max);
  return (last && last < from ? last : from).slice(0, 7);
}

/** Календарь: месяц со стрелками, дни недели, числа. from — выбранный первый день промежутка. */
export function calendar(
  step: AskStep,
  opts: { month: string; today: string; lang: Lang; data: (x: string) => string; from?: string },
): OutButton[] {
  const { month, today, lang, data, from } = opts;
  const can = (d: string) => dayAllowed(step, d, today) && (!from || d >= from);
  const turn = (n: number, sign: string): OutButton => {
    const to = shiftMonth(month, n);
    const days = daysIn(to);
    // Дальше в эту сторону выбирать нечего: стрелка туда не ведёт.
    const open = n < 0 ? can(days.at(-1)!) : can(days[0]!);
    return open ? { text: sign, data: data(`m${to}`) } : { text: " ", data: NOTHING };
  };
  const [year, m] = month.split("-").map(Number);
  const days = daysIn(month);
  const lead = (new Date(`${days[0]}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells: OutButton[] = [
    ...Array.from({ length: lead }, () => ({ text: " ", data: NOTHING })),
    ...days.map((d) =>
      can(d)
        ? {
            text: d === from ? `• ${Number(d.slice(8))}` : String(Number(d.slice(8))),
            data: data(`d${d}`),
          }
        : { text: " ", data: NOTHING },
    ),
  ];
  while (cells.length % 7) cells.push({ text: " ", data: NOTHING });
  return [
    ...row([
      turn(-1, "‹"),
      { text: `${MONTHS[lang][m! - 1]} ${year}`, data: NOTHING },
      turn(1, "›"),
    ]),
    ...row(WEEK[lang].map((text) => ({ text, data: NOTHING }))),
    ...Array.from({ length: cells.length / 7 }, (_, i) =>
      row(cells.slice(i * 7, i * 7 + 7)),
    ).flat(),
  ];
}

export const timeButtons = (step: AskStep, data: (x: string) => string): OutButton[] =>
  timeSlots(step).map((t, i) => ({
    text: t,
    data: data(`t${t.replace(":", "")}`),
    join: i % 4 > 0,
  }));

export const ratingButtons = (step: AskStep, data: (x: string) => string): OutButton[] =>
  Array.from({ length: step.scale ?? 5 }, (_, i) => ({
    text: step.scale === 10 ? String(i + 1) : `${i + 1} ⭐`,
    data: data(String(i + 1)),
    join: i % 5 > 0,
  }));
