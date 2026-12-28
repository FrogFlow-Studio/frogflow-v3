import type { Locale } from "@/core/i18n/locale";
import {
  accessEndsAt,
  latestOpened,
  newGrantFor,
  PERIODS,
  todaySchoolDay,
  WEEK_DAYS,
  weekIndexAt,
  weekState,
  type ClassAccess,
  type GradeClass,
  type GradeConfig,
  type Period,
  type Week,
  type WeekDay,
  type WeekState,
} from "@/core/grade-subs/model";
import { escapeHtml } from "../copy";
import { GRADE_COPY, dayLabel, dayMonth, weekDates, type GradeCopy } from "./copy";

type WeekFile = { path: string; name: string; size: number | null; day?: WeekDay };
type WeekLink = { title: string; url: string; day?: WeekDay };
type WeekMaterials = { files: WeekFile[]; links: WeekLink[] };

const materialsKey = (classId: string, subjectId: string, weekKey: string) =>
  `gsub_m:${classId}:${subjectId}:${weekKey}`;
const materialsCount = (m: WeekMaterials) => m.files.length + m.links.length;
const filterMaterialsByDay = (m: WeekMaterials, day: WeekDay | 0): WeekMaterials => ({
  files: m.files.filter((f) => (day === 0 ? f.day == null : f.day === day)),
  links: m.links.filter((l) => (day === 0 ? l.day == null : l.day === day)),
});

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
  /** Форматированные цены товаров подписки для вывода прямо на кнопках покупки. */
  prices?: ReadonlyMap<string, string>;
  /** Число материалов по ключу `materialsKey(classId, subjectId, weekKey)`. */
  counts?: ReadonlyMap<string, number>;
  /** Классы, в которых отмечены бесплатные примеры (`sample: true`). */
  samples?: ReadonlySet<string>;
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

const hasProducts = (cls: GradeClass) => PERIODS.some((p) => Boolean(cls.products[p]));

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
    const prev = g?.at(-1);
    const contiguous =
      prev != null &&
      prev.quarterId === w.quarterId &&
      weeks.slice(prev.index + 1, w.index).every((x) => x.holiday);
    if (contiguous) g!.push(w);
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
  const paid = new Set(acc?.weeks ?? []);
  const lines = [`<b>${escapeHtml(cls.title)}</b>`];
  const isActive = active(v, acc);
  if (isActive) lines.push(c.classUntil(untilText(v, acc)!));
  else if (acc?.weeks.length) lines.push(c.classEnded);
  else lines.push(c.classNone);
  const buy: Button[] = [];
  if (cls.open) {
    const grants: string[] = [];
    for (const p of ["week", "month", "quarter"] as const) {
      const pid = cls.products[p];
      if (!pid) continue;
      // Вычитаем уже оплаченные недели: оплаченную целиком четверть повторно не предлагаем.
      const got = newGrantFor(v.weeks, p, v.now, paid);
      if (got.length === 0) continue;
      const text = weeksText(c, v.weeks, got);
      grants.push(
        p === "week"
          ? c.grantWeek(text)
          : p === "month"
            ? c.grantMonth(text)
            : c.grantQuarter(text),
      );
      const baseLabel = c[PERIOD_BTN[p]] as string;
      const price = v.prices?.get(pid);
      buy.push({
        text: price ? `${baseLabel} · ${price}` : baseLabel,
        callback_data: `gs:b:${cls.id}:${p}`,
      });
    }
    if (grants.length) lines.push("", c.willOpen, ...grants, "", c.keepPaid);
    else if (!isActive) lines.push("", c.grantNothing);
  }
  if (cls.subjects.length) lines.push("", c.pickSubject);
  const subjects = cls.subjects.map((s) => ({
    text: s.title,
    callback_data: `gs:s:${cls.id}:${s.id}`,
  }));
  // Если у подписчика открыта текущая неделя — даём быстрые кнопки на сегодня (Пн–Пт) и на неделю.
  const latestIdx = isActive ? latestOpened(acc, v.weeks, v.now) : -1;
  const quickRows: Button[][] = [];
  if (latestIdx >= 0 && cls.subjects.length) {
    const latestWeek = v.weeks[latestIdx]!;
    const today = todaySchoolDay(latestWeek.day, v.now, v.tz);
    if (today) {
      quickRows.push([
        {
          text: c.todayBtn(dayLabel(latestWeek.day, today, v.locale)),
          callback_data: `gs:t:${cls.id}`,
        },
      ]);
    }
    quickRows.push([
      {
        text: c.currentWeekBtn(latestWeek.no),
        callback_data: `gs:k:${cls.id}:${latestWeek.quarterId}:${latestWeek.no}`,
      },
    ]);
  }
  const sampleRows: Button[][] =
    !isActive && v.samples?.has(cls.id)
      ? [[{ text: c.freeSampleBtn, callback_data: `gs:f:${cls.id}` }]]
      : [];
  // Кнопки покупки по одной в ряд: «Купить четверть» в три колонки на телефоне обрезается.
  // Без подписки главное — попробовать пример и купить; с подпиской — сегодня, неделя и предметы сверху.
  const buyRows = buy.map((b) => [b]);
  const keyboard = isActive
    ? [...quickRows, ...pairs(subjects), ...buyRows]
    : [...sampleRows, ...buyRows, ...pairs(subjects)];
  keyboard.push([{ text: c.toClasses, callback_data: "gs:h" }]);
  return { text: lines.join("\n"), keyboard };
}

/** Экран конкретной недели класса: список предметов с числом файлов и кнопка «Скачать всё». */
export function weekScreen(v: View, cls: GradeClass, quarterId: string, no: number): Screen | null {
  const c = m(v);
  const week = v.weeks.find((w) => w.quarterId === quarterId && w.no === no);
  if (!week) return null;
  let total = 0;
  const rows: Button[][] = cls.subjects.map((s) => {
    const cnt = v.counts?.get(materialsKey(cls.id, s.id, week.key));
    if (cnt) total += cnt;
    const tail = cnt == null ? "" : cnt > 0 ? ` · ${c.filesShort(cnt)}` : ` · ${c.soon}`;
    return [
      {
        text: `${s.title}${tail}`,
        callback_data: `gs:w:${cls.id}:${s.id}:${quarterId}:${no}`,
      },
    ];
  });
  const keyboard: Button[][] = [];
  if (total > 0 || !v.counts) {
    keyboard.push([
      {
        text: c.downloadAllWeek,
        callback_data: `gs:ka:${cls.id}:${quarterId}:${no}`,
      },
    ]);
  }
  keyboard.push(...rows);
  keyboard.push([{ text: c.back, callback_data: `gs:c:${cls.id}` }]);
  return {
    text: `${c.weekTitle(escapeHtml(cls.title), week.no, weekDates(week.day, v.locale))}\n\n${c.weekSubjectsHint}`,
    keyboard,
  };
}

/** Экран дней внутри недели предмета: Пн–Пт (только заполненные), общие материалы и «Скачать всё». */
export function dayScreen(
  v: View,
  cls: GradeClass,
  subjectId: string,
  week: Week,
  mats: WeekMaterials,
): Screen | null {
  const c = m(v);
  const subject = cls.subjects.find((s) => s.id === subjectId);
  if (!subject) return null;
  const keyboard: Button[][] = [];
  for (const d of WEEK_DAYS) {
    const cnt = materialsCount(filterMaterialsByDay(mats, d));
    if (cnt === 0) continue;
    keyboard.push([
      {
        text: `📄 ${dayLabel(week.day, d, v.locale)} (${cnt})`,
        callback_data: `gs:d:${cls.id}:${subject.id}:${week.quarterId}:${week.no}:${d}`,
      },
    ]);
  }
  const genCnt = materialsCount(filterMaterialsByDay(mats, 0));
  if (genCnt > 0) {
    keyboard.push([
      {
        text: `📄 ${c.dayGeneral} (${genCnt})`,
        callback_data: `gs:d:${cls.id}:${subject.id}:${week.quarterId}:${week.no}:0`,
      },
    ]);
  }
  keyboard.push([
    {
      text: c.downloadAllSubject,
      callback_data: `gs:d:${cls.id}:${subject.id}:${week.quarterId}:${week.no}:a`,
    },
  ]);
  keyboard.push([
    { text: c.back, callback_data: `gs:s:${cls.id}:${subject.id}:${week.quarterId}` },
  ]);
  return {
    text: c.dayTitle(escapeHtml(subject.title), week.no, weekDates(week.day, v.locale)),
    keyboard,
  };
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
    const cnt = v.counts?.get(materialsKey(cls.id, subject.id, w.key));
    const countTail =
      st === "open" && cnt != null ? (cnt > 0 ? ` · ${c.filesShort(cnt)}` : ` · ${c.soon}`) : "";
    const tail =
      st === "holiday"
        ? ` · ${c.stHoliday}`
        : nowWeek && nowWeek.quarterId === w.quarterId && nowWeek.no === w.no
          ? ` · ${c.nowMark}${countTail}`
          : countTail;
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
  if (cls.open && hasProducts(cls) && !active(v, acc))
    back.push({
      text: acc?.weeks.length ? c.renew : c.buySub,
      callback_data: `gs:c:${cls.id}`,
    });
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
            keyboard: [[{ text: c.buyQuarter, callback_data: `gs:b:${cls.id}:quarter` }]],
          }
        : { kind: "locked", text: c.weekPast, keyboard: [] };
    }
    const hadSub = (v.access.get(cls.id)?.weeks.length ?? 0) > 0;
    const canBuy = cls.open && hasProducts(cls);
    return {
      kind: "locked",
      text: hadSub ? c.weekLocked : c.weekLockedNoSub,
      keyboard: canBuy
        ? [[{ text: hadSub ? c.renew : c.buySub, callback_data: `gs:c:${cls.id}` }]]
        : [],
    };
  }
  if (st === "soon")
    return { kind: "soon", text: c.weekSoon(dayMonth(week.startsAt, v.locale, v.tz)) };
  return { kind: "open", week, title: c.weekFile(subject.title, week.no) };
}
