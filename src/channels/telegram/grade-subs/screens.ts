import type { Locale } from "@/core/i18n/locale";
import {
  accessEndsAt,
  grantFor,
  weekIndexAt,
  weekState,
  type ClassAccess,
  type GradeClass,
  type GradeConfig,
  type Period,
  type Week,
  type WeekState,
} from "@/core/grade-subs/model";
import { escapeHtml } from "../copy";
import { GRADE_COPY, dayMonth, weekDates, type GradeCopy } from "./copy";

/**
 * Экраны бота «Подписки по классам»: текст и кнопки. Чистые функции —
 * ни базы, ни Telegram; адаптер (menu.server.ts) их только отправляет.
 *
 * callback_data (до 64 байт; id классов, предметов и четвертей — до 12 знаков):
 * `gs:h` — классы; `gs:c:<класс>` — класс; `gs:s:<класс>:<предмет>[:<четверть>]` —
 * недели предмета; `gs:w:<класс>:<предмет>:<четверть>:<неделя>` — файлы недели;
 * покупка — `prod:<товар>` (карточка товара магазина с ценой и «В корзину»).
 */
export type Button = { text: string; callback_data: string };
export type Screen = { text: string; keyboard: Button[][] };

const DAY_MS = 86_400_000;

export type View = {
  cfg: GradeConfig;
  weeks: readonly Week[];
  access: ReadonlyMap<string, ClassAccess>;
  now: number;
  locale: Locale;
  tz: string;
};

const m = (v: View): GradeCopy => GRADE_COPY[v.locale];

/** Последний день подписки (включительно) — накануне открытия следующей недели. */
function untilText(v: View, acc: ClassAccess | undefined): string | null {
  const ends = accessEndsAt(v.weeks, acc);
  return ends == null ? null : dayMonth(ends - DAY_MS, v.locale, v.tz);
}

const active = (v: View, acc: ClassAccess | undefined) => {
  const ends = accessEndsAt(v.weeks, acc);
  return ends != null && ends > v.now;
};

function pairs(buttons: Button[]): Button[][] {
  const rows: Button[][] = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

export function homeScreen(v: View): Screen {
  const c = m(v);
  if (v.cfg.classes.length === 0) return { text: c.homeEmpty, keyboard: [] };
  const buttons = v.cfg.classes.map((cls) => {
    const acc = v.access.get(cls.id);
    const until = active(v, acc) ? untilText(v, acc) : null;
    const tail = until ? ` · ${c.active(until)}` : cls.open ? "" : ` · ${c.soon}`;
    return { text: `${cls.title}${tail}`, callback_data: `gs:c:${cls.id}` };
  });
  return { text: c.home, keyboard: pairs(buttons) };
}

/**
 * Номера недель для покупателя по четвертям: «недели 2–5» или «недели 9–10 +
 * недели 1–2» (месяц, перешедший в следующую четверть). Каникулы внутри
 * диапазона не оплачиваются и не показываются отдельно.
 */
function weeksText(c: GradeCopy, weeks: readonly Week[], idx: number[]): string {
  const groups: Week[][] = [];
  for (const i of idx) {
    const w = weeks[i]!;
    const g = groups.at(-1);
    if (g && g[0]!.quarterId === w.quarterId) g.push(w);
    else groups.push([w]);
  }
  return groups.map((g) => c.weeks(g[0]!.no, g.at(-1)!.no)).join(" + ");
}

const PERIOD_BTN: Record<Period, keyof GradeCopy> = {
  week: "buyWeek",
  month: "buyMonth",
  quarter: "buyQuarter",
};

export function classScreen(v: View, cls: GradeClass): Screen {
  const c = m(v);
  const acc = v.access.get(cls.id);
  const lines = [`<b>${escapeHtml(cls.title)}</b>`];
  const isActive = active(v, acc);
  if (isActive) lines.push(c.classUntil(untilText(v, acc)!));
  else if (acc?.weeks.length) lines.push(c.classEnded);
  else lines.push(c.classNone);
  const buy: Button[] = [];
  if (cls.open) {
    const last = acc?.weeks.at(-1) ?? -1;
    const grants: string[] = [];
    for (const p of ["week", "month", "quarter"] as const) {
      const pid = cls.products[p];
      if (!pid) continue;
      const got = grantFor(v.weeks, p, v.now, last);
      if (got.length === 0) continue;
      const text = weeksText(c, v.weeks, got);
      grants.push(
        p === "week"
          ? c.grantWeek(text)
          : p === "month"
            ? c.grantMonth(text)
            : c.grantQuarter(text),
      );
      buy.push({ text: c[PERIOD_BTN[p]] as string, callback_data: `prod:${pid}` });
    }
    if (grants.length) lines.push("", c.willOpen, ...grants, "", c.keepPaid);
    else lines.push("", c.grantNothing);
  }
  if (cls.subjects.length) lines.push("", c.pickSubject);
  const subjects = cls.subjects.map((s) => ({
    text: s.title,
    callback_data: `gs:s:${cls.id}:${s.id}`,
  }));
  // Кнопки покупки по одной в ряд: «Купить четверть» в три колонки на телефоне обрезается.
  // Без подписки главное — купить: покупка сверху; с подпиской — предметы сверху.
  const buyRows = buy.map((b) => [b]);
  const keyboard = isActive ? [...pairs(subjects), ...buyRows] : [...buyRows, ...pairs(subjects)];
  keyboard.push([{ text: c.toClasses, callback_data: "gs:h" }]);
  return { text: lines.join("\n"), keyboard };
}

/** Значок состояния недели в начале кнопки: видно с одного взгляда, без чтения хвоста. */
const STATE_ICON: Record<WeekState, string> = {
  open: "✅",
  soon: "⏳",
  locked: "🔒",
  holiday: "🌴",
};

/** Четверть, которую показать по умолчанию: та, что идёт (или ближайшая). */
export function currentQuarterId(v: View): string | null {
  const i = weekIndexAt(v.weeks, v.now);
  return i >= 0 ? v.weeks[i]!.quarterId : (v.weeks.at(-1)?.quarterId ?? null);
}

export function subjectScreen(
  v: View,
  cls: GradeClass,
  subjectId: string,
  quarterId: string | null,
): Screen | null {
  const c = m(v);
  const subject = cls.subjects.find((s) => s.id === subjectId);
  const qid = quarterId ?? currentQuarterId(v);
  const quarter = v.cfg.quarters.find((q) => q.id === qid);
  if (!subject || !quarter) return null;
  const paid = new Set(v.access.get(cls.id)?.weeks ?? []);
  const weeks = v.weeks.filter((w) => w.quarterId === quarter.id);
  const lines = [
    c.subjectTitle(escapeHtml(cls.title), escapeHtml(subject.title), escapeHtml(quarter.title)),
  ];
  const acc = v.access.get(cls.id);
  if (active(v, acc)) lines.push(c.classUntil(untilText(v, acc)!));
  lines.push("", c.legend);
  const nowIdx = weekIndexAt(v.weeks, v.now);
  const nowWeek = nowIdx >= 0 ? v.weeks[nowIdx] : undefined;
  const keyboard: Button[][] = weeks.map((w) => {
    const st = weekState(w, paid, v.now);
    const label = c.weekLabel(w.no, weekDates(w.day, v.locale));
    const tail =
      st === "holiday"
        ? ` · ${c.stHoliday}`
        : nowWeek && nowWeek.quarterId === w.quarterId && nowWeek.no === w.no
          ? ` · ${c.nowMark}`
          : "";
    return [
      {
        text: `${STATE_ICON[st]} ${label}${tail}`,
        callback_data: `gs:w:${cls.id}:${subject.id}:${quarter.id}:${w.no}`,
      },
    ];
  });
  const qi = v.cfg.quarters.findIndex((q) => q.id === quarter.id);
  const nav: Button[] = [];
  const prev = v.cfg.quarters[qi - 1];
  const next = v.cfg.quarters[qi + 1];
  if (prev)
    nav.push({ text: c.prevQuarter, callback_data: `gs:s:${cls.id}:${subject.id}:${prev.id}` });
  if (next)
    nav.push({ text: c.nextQuarter, callback_data: `gs:s:${cls.id}:${subject.id}:${next.id}` });
  if (nav.length) keyboard.push(nav);
  const back: Button[] = [{ text: c.back, callback_data: `gs:c:${cls.id}` }];
  if (cls.open && !active(v, acc)) back.push({ text: c.renew, callback_data: `gs:c:${cls.id}` });
  keyboard.push(back);
  return { text: lines.join("\n"), keyboard };
}

export type WeekTap =
  | { kind: "open"; week: Week; title: string }
  | { kind: "locked"; text: string; keyboard: Button[][] }
  | { kind: "holiday"; text: string }
  | { kind: "soon"; text: string }
  | { kind: "missing" };

/** Что делать по нажатию на неделю: выдать файлы или объяснить, почему нельзя. */
export function weekTap(
  v: View,
  cls: GradeClass,
  subjectId: string,
  quarterId: string,
  no: number,
): WeekTap {
  const c = m(v);
  const subject = cls.subjects.find((s) => s.id === subjectId);
  const week = v.weeks.find((w) => w.quarterId === quarterId && w.no === no);
  if (!subject || !week) return { kind: "missing" };
  const st = weekState(week, new Set(v.access.get(cls.id)?.weeks ?? []), v.now);
  if (st === "holiday") return { kind: "holiday", text: c.stHoliday };
  if (st === "locked") {
    // Сразу кнопка к покупке: родитель не ищет, где продлить. Прошедшую неделю
    // продление не открывает (оно идёт вперёд), её открывает только четверть.
    const cur = weekIndexAt(v.weeks, v.now);
    if (cur >= 0 && week.index < cur) {
      const qp = cls.products.quarter;
      const sameQuarter = v.weeks[cur]!.quarterId === week.quarterId;
      return cls.open && qp && sameQuarter
        ? {
            kind: "locked",
            text: c.weekPastQuarter,
            keyboard: [[{ text: c.buyQuarter, callback_data: `prod:${qp}` }]],
          }
        : { kind: "locked", text: c.weekPast, keyboard: [] };
    }
    return {
      kind: "locked",
      text: c.weekLocked,
      keyboard: cls.open ? [[{ text: c.renew, callback_data: `gs:c:${cls.id}` }]] : [],
    };
  }
  if (st === "soon")
    return { kind: "soon", text: c.weekSoon(dayMonth(week.startsAt, v.locale, v.tz)) };
  return { kind: "open", week, title: c.weekFile(subject.title, week.no) };
}
