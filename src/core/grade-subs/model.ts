import { localToInstant } from "@/core/courses/cohort";

/**
 * Подписки на учебные материалы по классам (персональный модуль AATeach,
 * включается `bots.settings.grade_subs`). Чистый модуль, без базы.
 *
 * Год делится на четверти, четверть — на недели. Неделя открывается в свой
 * день и час (по умолчанию понедельник 08:00 по поясу магазина). Подписка —
 * не запись в базе, а вывод из оплаченных заказов: какие недели какого
 * класса дала каждая покупка. Возврат денег (заказ больше не «выдан»)
 * убирает его недели сам, без отдельной уборки.
 *
 * Правила (ТЗ Анастасии, 27.12.2026):
 * - неделя — текущая неделя; месяц — текущая и ещё три (4 учебные недели);
 * - купили неделю или месяц в субботу или воскресенье — срок идёт со
 *   следующей недели, а уходящая открывается сразу, сверх срока (решение
 *   Якова 27.12: покупка в выходные не сгорает за два дня);
 *   четверть — все недели четверти, прошлые тоже;
 * - продление продолжает с недели после последней оплаченной, без пропуска;
 * - неделя покупки — по дате заказа, а не подтверждения чека;
 * - каникулы (неделя без материалов) срок не съедают;
 * - кончился срок — новые недели не приходят, оплаченные остаются.
 */

export const PERIODS = ["week", "month", "quarter"] as const;
export type Period = (typeof PERIODS)[number];
/** Учебный день внутри недели: 1 = Пн, 2 = Вт, 3 = Ср, 4 = Чт, 5 = Пт; без day — вся неделя. */
export const WEEK_DAYS = [1, 2, 3, 4, 5] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];
export function parseWeekDay(v: unknown): WeekDay | undefined {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5 ? v : undefined;
}
/** Сколько учебных недель даёт срок; четверть считается целиком. */
export const PERIOD_WEEKS: Record<Exclude<Period, "quarter">, number> = { week: 1, month: 4 };

export const CLASSES_MAX = 12;
export const SUBJECTS_MAX = 20;
export const QUARTERS_MAX = 8;
export const QUARTER_WEEKS_MAX = 16;
export const TITLE_MAX = 60;
export const ID_RE = /^[a-z0-9_-]{1,12}$/; // короткие: идут в callback_data (до 64 байт)
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export type Quarter = {
  id: string;
  title: string;
  /** Первый день недели 1 (YYYY-MM-DD, обычно понедельник). */
  start: string;
  weeks: number;
  /** Номера недель-каникул: без материалов, срок подписки не съедают. */
  holidays: number[];
};

export type Subject = { id: string; title: string };

export type GradeClass = {
  id: string;
  title: string;
  subjects: Subject[];
  /** Товары магазина, которыми продаётся класс: срок → id товара. */
  products: Partial<Record<Period, string>>;
  /** Продаётся ли класс сейчас; закрытый показан покупателю как «скоро». */
  open: boolean;
};

export type OpenDaysBefore = 0 | 1 | 2;

export type GradeConfig = {
  /** Час открытия недели в поясе магазина, HH:MM. */
  openTime: string;
  /**
   * За сколько дней до старта недели открывать доступ и слать уведомление:
   * 0 — в день старта (понедельник), 1 — накануне (воскресенье), 2 — за 2 дня (суббота).
   * Учебные даты недели (пн–пт) при этом не сдвигаются.
   */
  openDaysBefore?: OpenDaysBefore;
  quarters: Quarter[];
  classes: GradeClass[];
  /** Ключи недель (`<четверть>:<номер>`), открытых продавцом досрочно («Открыть сейчас»). */
  openedNow?: string[];
  /**
   * Запретить пересылку и сохранение файлов (protect_content Telegram).
   * По умолчанию выключено: родители распечатывают задания, а защищённый
   * файл не скачать и не отправить на печать.
   */
  protect: boolean;
  /**
   * Водяной знак на PDF (имя, @логин/ID и номер заказа подписчика на каждой странице):
   * файлы можно скачивать и печатать, но при сливе видно, чей экземпляр.
   */
  watermark?: boolean;
};

export const EMPTY_CONFIG: GradeConfig = {
  openTime: "08:00",
  openDaysBefore: 0,
  quarters: [],
  classes: [],
  openedNow: [],
  protect: false,
  watermark: false,
};

const str = (v: unknown, max = TITLE_MAX): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
}

/**
 * Настройка из app_settings в рабочий вид. Битые записи отбрасываются по
 * одной, а не всё целиком: опечатка в одной четверти не прячет классы.
 */
export function parseConfig(raw: unknown): GradeConfig {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      return EMPTY_CONFIG;
    }
  }
  const o = obj(v);
  const openTime =
    typeof o.openTime === "string" && TIME_RE.test(o.openTime) ? o.openTime : "08:00";
  const openDaysBefore: OpenDaysBefore =
    o.openDaysBefore === 1 || o.openDaysBefore === 2 ? o.openDaysBefore : 0;
  const quarters = uniqueById(
    list(o.quarters, QUARTERS_MAX).flatMap((q): Quarter[] => {
      const r = obj(q);
      const id = str(r.id, 12);
      const start = str(r.start, 10);
      const weeks = Number(r.weeks);
      if (!ID_RE.test(id) || !DAY_RE.test(start) || Number.isNaN(Date.parse(start))) return [];
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > QUARTER_WEEKS_MAX) return [];
      const holidays = [
        ...new Set(
          list(r.holidays, QUARTER_WEEKS_MAX)
            .map(Number)
            .filter((n) => Number.isInteger(n) && n >= 1 && n <= weeks),
        ),
      ].sort((a, b) => a - b);
      return [{ id, title: str(r.title) || id, start, weeks, holidays }];
    }),
  ).sort((a, b) => a.start.localeCompare(b.start));
  const classes = uniqueById(
    list(o.classes, CLASSES_MAX).flatMap((c): GradeClass[] => {
      const r = obj(c);
      const id = str(r.id, 12);
      if (!ID_RE.test(id)) return [];
      const subjects = uniqueById(
        list(r.subjects, SUBJECTS_MAX).flatMap((s): Subject[] => {
          const sr = obj(s);
          const sid = str(sr.id, 12);
          const title = str(sr.title);
          return ID_RE.test(sid) && title ? [{ id: sid, title }] : [];
        }),
      );
      const pr = obj(r.products);
      const products: Partial<Record<Period, string>> = {};
      for (const p of PERIODS) {
        const pid = str(pr[p], 64);
        if (pid) products[p] = pid;
      }
      return [{ id, title: str(r.title) || id, subjects, products, open: r.open === true }];
    }),
  );
  const validWeekKeys = new Set<string>();
  for (const q of quarters)
    for (let no = 1; no <= q.weeks; no++) validWeekKeys.add(weekKey(q.id, no));
  const openedNow = [
    ...new Set(
      list(o.openedNow, QUARTERS_MAX * QUARTER_WEEKS_MAX)
        .map((x) => str(x, 30))
        .filter((k) => validWeekKeys.has(k)),
    ),
  ];
  return {
    openTime,
    openDaysBefore,
    quarters,
    classes,
    ...(openedNow.length ? { openedNow } : {}),
    protect: o.protect === true,
    watermark: o.watermark === true,
  };
}

export type Week = {
  /** Ключ недели: `<четверть>:<номер>`, по нему лежат материалы. */
  key: string;
  quarterId: string;
  no: number;
  /** Место в учебном году (сквозной порядок по всем четвертям), с нуля. */
  index: number;
  /** Первый день недели в поясе магазина, YYYY-MM-DD. */
  day: string;
  /** Когда открывается (мс). */
  startsAt: number;
  /** Конец недели: начало следующей календарной (мс). */
  endsAt: number;
  /** Начало выходных этой недели: суббота 00:00 в поясе магазина (мс). */
  weekendAt: number;
  holiday: boolean;
  /** Неделя открыта продавцом досрочно (доступна оплатившим до startsAt). */
  openedNow?: boolean;
};

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function addDays(day: string, n: number): string {
  const t = Date.parse(`${day}T00:00:00Z`) + n * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

export const weekKey = (quarterId: string, no: number) => `${quarterId}:${no}`;

/** Сдвиг даты YYYY-MM-DD на `n` дней (экспортируется для подписей дней недели Пн–Пт). */
export const shiftIsoDay = addDays;

/**
 * Какой учебный день (1 = Пн … 5 = Пт) недели `weekStartDay` идёт сегодня
 * в поясе `tz`. Если сегодня выходные или другая неделя — `null`.
 */
export function todaySchoolDay(weekStartDay: string, now: number, tz: string): WeekDay | null {
  const localToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now));
  const diff = Math.round(
    (Date.parse(`${localToday}T00:00:00Z`) - Date.parse(`${weekStartDay}T00:00:00Z`)) / DAY_MS,
  );
  return diff >= 0 && diff <= 4 ? ((diff + 1) as WeekDay) : null;
}

/** Все недели учебного года по порядку, в поясе магазина. */
export function calendar(cfg: GradeConfig, tz: string): Week[] {
  const out: Week[] = [];
  const lead = cfg.openDaysBefore === 1 || cfg.openDaysBefore === 2 ? cfg.openDaysBefore : 0;
  const early = new Set(cfg.openedNow ?? []);
  for (const q of cfg.quarters) {
    for (let no = 1; no <= q.weeks; no++) {
      const day = addDays(q.start, (no - 1) * 7);
      const openDay = lead ? addDays(day, -lead) : day;
      const startsAt = localToInstant(`${openDay}T${cfg.openTime}`, tz).getTime();
      const endsAt = startsAt + WEEK_MS;
      const satAt = localToInstant(`${addDays(day, 5)}T00:00`, tz).getTime();
      const key = weekKey(q.id, no);
      out.push({
        key,
        quarterId: q.id,
        no,
        index: 0,
        day,
        startsAt,
        endsAt,
        // Если неделя открывается заранее (Сб/Вс), суббота относится к концу текущей
        // календарной недели не позже её endsAt.
        weekendAt: Math.min(endsAt, satAt),
        holiday: q.holidays.includes(no),
        ...(early.has(key) ? { openedNow: true } : {}),
      });
    }
  }
  out.sort((a, b) => a.startsAt - b.startsAt);
  out.forEach((w, i) => (w.index = i));
  return out;
}

/**
 * Учебная неделя, к которой относится момент `t`: та, что идёт; между
 * четвертями и на каникулах — ближайшая следующая учебная. -1 — после
 * последней недели календаря (позже четверть добавят — найдётся она).
 */
export function weekIndexAt(weeks: readonly Week[], t: number): number {
  let i = weeks.findIndex((w) => t < w.endsAt);
  if (i < 0) return -1;
  // До начала года или между неделями — неделя, что откроется следующей.
  while (i < weeks.length && weeks[i]!.holiday) i++;
  return i < weeks.length ? i : -1;
}

export type Purchase = {
  orderId: number;
  /** Позиция заказа: одна позиция — одна покупка; ручная выдача — `g:<id>`. */
  itemId: string;
  /** Когда оформлен заказ (мс). */
  at: number;
  classId: string;
  period: Period;
  /** Ручная выдача: сколько учебных недель (вместо срока товара). */
  count?: number;
};

export type ClassAccess = {
  classId: string;
  /** Оплаченные недели (индексы календаря), по возрастанию. */
  weeks: number[];
  /** Какая покупка дала какую неделю — для истории и переноса класса. */
  byPurchase: { itemId: string; weeks: number[] }[];
};

/** Сколько недель дала бы покупка: для экрана «что откроется сразу». */
export function grantFor(
  weeks: readonly Week[],
  period: Period,
  at: number,
  last: number,
  count?: number,
): number[] {
  const cur = weekIndexAt(weeks, at);
  if (cur < 0) return [];
  const w = weeks[cur]!;
  if (period === "quarter") {
    return weeks.filter((x) => x.quarterId === w.quarterId && !x.holiday).map((x) => x.index);
  }
  const need = count ?? PERIOD_WEEKS[period];
  // Выходные идущей недели: срок — со следующей, уходящая — сразу и сверх срока.
  const weekend = at >= w.startsAt && at >= w.weekendAt;
  const out: number[] = weekend && last < cur ? [cur] : [];
  const from = Math.max(weekend ? cur + 1 : cur, last + 1);
  let paid = 0;
  for (let i = from; i < weeks.length && paid < need; i++)
    if (!weeks[i]!.holiday) {
      out.push(i);
      paid++;
    }
  return out;
}

/**
 * Какие НОВЫЕ (ещё не оплаченные) недели добавит покупка срока `period`.
 * Защищает от повторной покупки уже полностью оплаченной четверти.
 */
export function newGrantFor(
  weeks: readonly Week[],
  period: Period,
  at: number,
  paid: ReadonlySet<number>,
  count?: number,
): number[] {
  let last = -1;
  for (const idx of paid) if (idx > last) last = idx;
  return grantFor(weeks, period, at, last, count).filter((i) => !paid.has(i));
}

/**
 * Недели каждого класса по оплаченным покупкам. Покупки идут по времени
 * заказа (при равенстве — по номеру заказа и позиции): продление
 * продолжает с недели после последней оплаченной.
 */
export function accessByClass(
  weeks: readonly Week[],
  purchases: readonly Purchase[],
): Map<string, ClassAccess> {
  const sorted = [...purchases].sort(
    (a, b) => a.at - b.at || a.orderId - b.orderId || a.itemId.localeCompare(b.itemId),
  );
  const out = new Map<string, ClassAccess>();
  const last = new Map<string, number>();
  for (const p of sorted) {
    const acc = out.get(p.classId) ?? { classId: p.classId, weeks: [], byPurchase: [] };
    const got = grantFor(weeks, p.period, p.at, last.get(p.classId) ?? -1, p.count);
    acc.byPurchase.push({ itemId: p.itemId, weeks: got });
    acc.weeks = [...new Set([...acc.weeks, ...got])].sort((a, b) => a - b);
    if (got.length) last.set(p.classId, Math.max(last.get(p.classId) ?? -1, ...got));
    out.set(p.classId, acc);
  }
  return out;
}

export type WeekState = "open" | "soon" | "locked" | "holiday";

/**
 * Состояние недели для покупателя: открыта (оплачена и наступила), скоро
 * (оплачена, ещё не наступила), закрыта (не оплачена) или каникулы.
 */
export function weekState(week: Week, paid: ReadonlySet<number>, now: number): WeekState {
  if (week.holiday) return "holiday";
  if (!paid.has(week.index)) return "locked";
  return week.openedNow || week.startsAt <= now ? "open" : "soon";
}

/**
 * Когда кончается подписка класса: начало первой учебной недели после
 * последней оплаченной (каникулы между ними срок не съедают). Без такой
 * недели в календаре — конец последней оплаченной. null — ничего не оплачено.
 */
export function accessEndsAt(weeks: readonly Week[], acc: ClassAccess | undefined): number | null {
  const lastIdx = acc?.weeks.at(-1);
  if (lastIdx == null) return null;
  const next = weeks.find((w) => w.index > lastIdx && !w.holiday);
  return next ? next.startsAt : weeks[lastIdx]!.endsAt;
}

/** Последняя оплаченная неделя, которая уже открылась; -1 — нет такой. */
export function latestOpened(acc: ClassAccess | undefined, weeks: readonly Week[], now: number) {
  const open = (acc?.weeks ?? []).filter((i) => weeks[i]!.openedNow || weeks[i]!.startsAt <= now);
  return open.length ? open[open.length - 1]! : -1;
}

/** Отметки сообщений одного покупателя по одному классу (ключи недель). */
export type NotifyMarks = {
  /** О какой неделе уже сказали «открыта». */
  open?: string;
  /** Напоминания о конце срока: «<неделя>:2» — за 2 дня, «<неделя>:1» — в последний день. */
  warn?: string;
  /** «Подписка закончилась» после этой недели. */
  end?: string;
  /** Последняя рассылка продавца, которую этот покупатель уже получил (её id). */
  bc?: string;
};

export function parseMarks(raw: string | null): NotifyMarks {
  if (!raw) return {};
  try {
    const o = obj(JSON.parse(raw));
    const pick = (k: string) =>
      typeof o[k] === "string" ? (o[k] as string).slice(0, 40) : undefined;
    return {
      open: pick("open"),
      warn: pick("warn"),
      end: pick("end"),
      bc: pick("bc"),
    };
  } catch {
    return {};
  }
}

export type Notice =
  | { kind: "open"; week: Week }
  | { kind: "warn"; week: Week; daysLeft: 1 | 2; endsAt: number }
  | { kind: "end"; week: Week };

/** «Закончилась» не шлём, если с конца прошло больше суток: старое не будим. */
const END_GRACE_MS = DAY_MS;

/**
 * Какое сообщение пора отправить покупателю по классу (одно за проход
 * крона, самое важное). `filled` — есть ли файлы в неделе: пустую неделю не
 * объявляем, сообщение уйдёт, когда файлы появятся. Отметку ставит
 * вызывающий условной записью ДО отправки.
 */
export function dueNotice(
  weeks: readonly Week[],
  acc: ClassAccess | undefined,
  marks: NotifyMarks,
  now: number,
  filled: (week: Week) => boolean,
): Notice | null {
  if (!acc?.weeks.length) return null;
  const latest = latestOpened(acc, weeks, now);
  if (latest >= 0) {
    const week = weeks[latest]!;
    const markedIdx = marks.open ? weeks.findIndex((w) => w.key === marks.open) : -1;
    if (week.key !== marks.open && latest > markedIdx && filled(week))
      return { kind: "open", week };
  }
  const lastIdx = acc.weeks.at(-1)!;
  const last = weeks[lastIdx]!;
  const endsAt = accessEndsAt(weeks, acc)!;
  // Неделя ещё не началась — про конец срока говорить рано.
  if (last.startsAt > now) return null;
  if (now >= endsAt) {
    if (marks.end !== last.key && now - endsAt < END_GRACE_MS) return { kind: "end", week: last };
    return null;
  }
  const left = endsAt - now;
  const daysLeft: 1 | 2 | null = left <= DAY_MS ? 1 : left <= 2 * DAY_MS ? 2 : null;
  if (!daysLeft) return null;
  const mark = `${last.key}:${daysLeft}`;
  // После «последнего дня» напоминание «за 2 дня» уже не нужно.
  if (marks.warn === mark || (daysLeft === 2 && marks.warn === `${last.key}:1`)) return null;
  return { kind: "warn", week: last, daysLeft, endsAt };
}

/** Класс и срок по id товара: какой товар что продаёт. */
export function productTarget(
  cfg: GradeConfig,
  productId: string,
): { classId: string; period: Period } | null {
  for (const c of cfg.classes)
    for (const p of PERIODS) if (c.products[p] === productId) return { classId: c.id, period: p };
  return null;
}

/**
 * Ручные правки продавца по одному покупателю: выданные недели (подарок,
 * компенсация, продление) и перенос покупки в другой класс («ошиблись
 * классом»). Каждая — с причиной и кто сделал: видно в карточке подписчика.
 */
export type ManualGrant = {
  id: string;
  classId: string;
  /** Сколько учебных недель: продолжает с недели после последней оплаченной. */
  weeks: number;
  at: number;
  reason: string;
  by: string;
};

export type ClassMove = {
  /** Позиция заказа, которую перенесли. */
  itemId: string;
  from: string;
  to: string;
  at: number;
  reason: string;
  by: string;
};

export type Adjustments = { grants: ManualGrant[]; moves: ClassMove[] };

export const GRANT_WEEKS_MAX = 16;
export const REASON_MAX = 200;
/** Правок на одного покупателя: запись остаётся маленькой. */
export const ADJUSTMENTS_MAX = 40;

export const EMPTY_ADJUSTMENTS: Adjustments = { grants: [], moves: [] };

export function parseAdjustments(raw: string | null): Adjustments {
  if (!raw) return EMPTY_ADJUSTMENTS;
  let o: Record<string, unknown>;
  try {
    o = obj(JSON.parse(raw));
  } catch {
    return EMPTY_ADJUSTMENTS;
  }
  const grants = list(o.grants, ADJUSTMENTS_MAX).flatMap((g): ManualGrant[] => {
    const r = obj(g);
    const id = str(r.id, 20);
    const classId = str(r.classId, 12);
    const weeks = Number(r.weeks);
    const at = Number(r.at);
    if (!id || !ID_RE.test(classId) || !Number.isFinite(at)) return [];
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > GRANT_WEEKS_MAX) return [];
    return [{ id, classId, weeks, at, reason: str(r.reason, REASON_MAX), by: str(r.by, 60) }];
  });
  const moves = list(o.moves, ADJUSTMENTS_MAX).flatMap((m): ClassMove[] => {
    const r = obj(m);
    const itemId = str(r.itemId, 40);
    const from = str(r.from, 12);
    const to = str(r.to, 12);
    const at = Number(r.at);
    if (!itemId || !ID_RE.test(from) || !ID_RE.test(to) || !Number.isFinite(at)) return [];
    return [{ itemId, from, to, at, reason: str(r.reason, REASON_MAX), by: str(r.by, 60) }];
  });
  return { grants: uniqueById(grants), moves };
}

/**
 * Покупки с учётом правок: перенесённая позиция считается в новом классе
 * (последний перенос главный), ручная выдача — покупка «N недель» в момент
 * выдачи. Ручная выдача не номер заказа: orderId 0.
 */
export function applyAdjustments(purchases: readonly Purchase[], adj: Adjustments): Purchase[] {
  const moved = new Map<string, string>();
  for (const m of [...adj.moves].sort((a, b) => a.at - b.at)) moved.set(m.itemId, m.to);
  return [
    ...purchases.map((p) => {
      const to = moved.get(p.itemId);
      return to ? { ...p, classId: to } : p;
    }),
    ...adj.grants.map((g): Purchase => ({
      orderId: 0,
      itemId: `g:${g.id}`,
      at: g.at,
      classId: g.classId,
      period: "week",
      count: g.weeks,
    })),
  ];
}
