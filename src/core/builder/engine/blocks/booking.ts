import type { Block, BlockContext, Conversation, Effects, Inbound, Row } from "../types";
import { jobsAbout, moveJobs, snapshot } from "../snapshot";
import { render } from "../template";

/**
 * Блок «booking.slots»: выбор дня и времени, бронь слота без двойной записи.
 *
 * params:
 *   table        таблица броней (по умолчанию "bookings")
 *   resource     переменная или текст, чей это график (мастер, кабинет): "{master.name}" или "main"
 *   service      переменная с выбранной услугой (строка таблицы), чтобы взять название и длительность
 *   durationField  поле длительности в минутах у услуги; иначе durationMinutes
 *   durationMinutes  длительность по умолчанию, 60
 *   stepMinutes  шаг сетки слотов, по умолчанию 30
 *   workDays     дни недели ISO (1 = пн … 7 = вс), по умолчанию 1–6
 *   open, close  часы работы "10:00", "19:00"
 *   daysAhead    сколько дней показывать, по умолчанию 7
 *   leadMinutes  не раньше чем через столько минут от «сейчас», по умолчанию 60
 *   utcOffset    часовой пояс "+05:00" (Казахстан), "+06:00" (Кыргызстан)
 *   saveAs       переменная для результата, по умолчанию "booking"
 *   calendar     true — день и время выбираются в календаре внутри чата (приложение), а не
 *                кнопками. Без адреса приложения (проба без сети) остаются кнопки.
 *   breaks       перерывы: "13:00-14:00, 16:00-16:15"
 *   daysOff      выходные и отпуск: "31.12.2026, 01.01.2027 - 08.01.2027"
 *   daysOffField столбец с выходными у выбранной строки из resource: у каждого мастера свои
 *   waitlist     true — нет подходящего времени, бот предложит сообщить, когда освободится
 *   button       {ru,...} подпись кнопки, которая открывает календарь
 */

/** Что нужно, чтобы посчитать свободное время: и шагу бота, и календарю в приложении. */
export type SlotContext = Pick<BlockContext, "params" | "conv" | "store" | "now" | "appBase">;

type Range = [string, string];

interface Params {
  table: string;
  resource: string;
  serviceVar: string | undefined;
  durationField: string | undefined;
  durationMinutes: number;
  stepMinutes: number;
  workDays: number[];
  open: number;
  close: number;
  daysAhead: number;
  leadMinutes: number;
  offsetMinutes: number;
  saveAs: string;
  calendar: boolean;
  breaks: Array<[number, number]>;
  off: Range[];
  waitlist: boolean;
}

const TEXT = {
  chooseDay: {
    ru: "Выберите день",
    kk: "Күнді таңдаңыз",
    uz: "Kunni tanlang",
    en: "Choose a day",
    ky: "Күндү тандаңыз",
  },
  notify: {
    ru: "Сообщить, если освободится раньше",
    kk: "Ертерек босаса, хабарлау",
    uz: "Ertaroq bo'shasa, xabar berish",
    en: "Tell me if something opens earlier",
    ky: "Эртерээк бошосо, билдирүү",
  },
  willNotify: {
    ru: "Хорошо, напишем вам, как только освободится время.",
    kk: "Жақсы, уақыт босаған бойда жазамыз.",
    uz: "Yaxshi, vaqt bo'shashi bilan yozamiz.",
    en: "Done, we will write as soon as a time opens up.",
    ky: "Макул, убакыт бошогондо жазабыз.",
  },
  chooseTime: {
    ru: "Выберите время",
    kk: "Уақытты таңдаңыз",
    uz: "Vaqtni tanlang",
    en: "Choose a time",
    ky: "Убакытты тандаңыз",
  },
  noSlots: {
    ru: "В ближайшие дни свободного времени нет.",
    kk: "Жақын күндері бос уақыт жоқ.",
    uz: "Yaqin kunlarda bo'sh vaqt yo'q.",
    en: "No free time in the coming days.",
    ky: "Жакынкы күндөрү бош убакыт жок.",
  },
  taken: {
    ru: "Это время только что заняли. Выберите другое.",
    kk: "Бұл уақытты жаңа ғана біреу алды. Басқасын таңдаңыз.",
    uz: "Bu vaqt hozirgina band qilindi. Boshqasini tanlang.",
    en: "This time was just taken. Please choose another.",
    ky: "Бул убакытты азыр эле ээлешти. Башкасын тандаңыз.",
  },
  calendar: {
    ru: "Выберите день и время в календаре.",
    kk: "Күн мен уақытты күнтізбеден таңдаңыз.",
    uz: "Kun va vaqtni kalendardan tanlang.",
    en: "Pick a day and time in the calendar.",
    ky: "Күн менен убакытты календардан тандаңыз.",
  },
  open: {
    ru: "📅 Открыть календарь",
    kk: "📅 Күнтізбені ашу",
    uz: "📅 Kalendarni ochish",
    en: "📅 Open the calendar",
    ky: "📅 Календарды ачуу",
  },
  back: {
    ru: "← Другой день",
    kk: "← Басқа күн",
    uz: "← Boshqa kun",
    en: "← Another day",
    ky: "← Башка күн",
  },
};

function hm(s: unknown, fallback: number): number {
  if (typeof s !== "string") return fallback;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

function offset(s: unknown): number {
  const m = typeof s === "string" ? /^([+-])(\d{2}):(\d{2})$/.exec(s) : null;
  if (!m) return 5 * 60;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
}

const iso = (s: string): string | null => {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  const d = m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : s;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00Z`) : NaN;
  return Number.isFinite(at) && new Date(at).toISOString().startsWith(d) ? d : null;
};

/** Выходные из текста: дни и промежутки через запятую. Непонятное пропускает. */
export function daysOffOf(raw: unknown): Range[] {
  return String(raw ?? "")
    .split(/[,;\n]/)
    .flatMap((part): Range[] => {
      const s = part.trim();
      const one = iso(s);
      if (one) return [[one, one]];
      const m = /^(\S+?)\s*(?:-|–|—|\.\.|\s)\s*(\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{2}-\d{2})$/.exec(
        s,
      );
      const [from, to] = [m && iso(m[1]!), m && iso(m[2]!)];
      return from && to && from <= to ? [[from, to]] : [];
    });
}

/** Перерывы из текста «13:00-14:00, 16:00-16:15», в минутах от полуночи. */
export function breaksOf(raw: unknown): Array<[number, number]> {
  return String(raw ?? "")
    .split(/[,;\n]/)
    .flatMap((part): Array<[number, number]> => {
      const m = /^\s*(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})\s*$/.exec(part);
      const [from, to] = [hm(m?.[1], -1), hm(m?.[2], -1)];
      return from >= 0 && to > from && to <= 1440 ? [[from, to]] : [];
    });
}

/** Переменная из resource: «{master.name}» — master. */
const ownerVar = (resource: string) => /\{([a-z][a-z0-9_]*)\./.exec(resource)?.[1];

function readParams(ctx: SlotContext): Params {
  const p = ctx.params;
  const service = typeof p.service === "string" ? p.service.replace(/[{}]/g, "") : undefined;
  return {
    table: typeof p.table === "string" ? p.table : "bookings",
    resource: typeof p.resource === "string" ? p.resource : "main",
    serviceVar: service,
    durationField: typeof p.durationField === "string" ? p.durationField : undefined,
    durationMinutes: num(p.durationMinutes, 60),
    stepMinutes: num(p.stepMinutes, 30),
    workDays: Array.isArray(p.workDays)
      ? p.workDays.filter((d): d is number => typeof d === "number")
      : [1, 2, 3, 4, 5, 6],
    open: hm(p.open, 10 * 60),
    close: hm(p.close, 19 * 60),
    daysAhead: num(p.daysAhead, 7),
    leadMinutes: typeof p.leadMinutes === "number" ? p.leadMinutes : 60,
    offsetMinutes: offset(p.utcOffset),
    saveAs: typeof p.saveAs === "string" ? p.saveAs : "booking",
    calendar: p.calendar === true && Boolean(ctx.appBase),
    breaks: breaksOf(p.breaks),
    off: [...daysOffOf(p.daysOff), ...ownDaysOff(ctx)],
    waitlist: p.waitlist === true,
  };
}

/** Отпуск самого мастера: из его строки, которую выбрал клиент. */
function ownDaysOff(ctx: SlotContext): Range[] {
  const { resource, daysOffField: field } = ctx.params;
  const name = typeof resource === "string" ? ownerVar(resource) : undefined;
  const row = name ? ctx.conv.vars[name] : undefined;
  if (typeof field !== "string" || typeof row !== "object" || row === null) return [];
  return daysOffOf(row[field]);
}

/** Местная дата YYYY-MM-DD и день недели ISO для момента времени. */
function localDay(at: Date, offsetMinutes: number): { date: string; weekday: number } {
  const local = new Date(at.getTime() + offsetMinutes * 60_000);
  const date = local.toISOString().slice(0, 10);
  const wd = local.getUTCDay();
  return { date, weekday: wd === 0 ? 7 : wd };
}

/** Момент UTC для местной даты и минут от полуночи. */
function toUtc(date: string, minutes: number, offsetMinutes: number): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) + (minutes - offsetMinutes) * 60_000);
}

const pad = (n: number) => String(n).padStart(2, "0");
const fmtTime = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const fmtDate = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;

function duration(ctx: SlotContext, p: Params): number {
  const service = p.serviceVar ? ctx.conv.vars[p.serviceVar.split(".")[0]!] : undefined;
  if (service && typeof service === "object" && p.durationField) {
    const d = (service as Row)[p.durationField];
    if (typeof d === "number" && d > 0) return d;
  }
  return p.durationMinutes;
}

function resourceName(ctx: SlotContext, p: Params): string {
  return render(p.resource, ctx.conv.vars);
}

/** Ключи сетки, которые займёт бронь с началом start (минуты) и длительностью d. */
function keysFor(resource: string, date: string, start: number, d: number, step: number): string[] {
  const keys: string[] = [];
  for (let m = start; m < start + d; m += step)
    keys.push(`booking:${resource}:${date}T${fmtTime(m)}`);
  return keys;
}

async function freeTimes(
  ctx: SlotContext,
  p: Params,
  date: string,
  weekday: number,
): Promise<number[]> {
  const d = duration(ctx, p);
  const res = resourceName(ctx, p);
  const taken = await ctx.store.claimedKeys(`booking:${res}:${date}T`);
  return gridTimes(p, ctx.now, date, weekday, d).filter(
    (m) => !keysFor(res, date, m, d, p.stepMinutes).some((k) => taken.has(k)),
  );
}

/** Дни со свободным временем: до 60 календарных дней вперёд, пока не наберётся daysAhead. */
async function daysWithTimes(
  ctx: SlotContext,
  p: Params,
): Promise<Array<{ date: string; times: number[] }>> {
  const days: Array<{ date: string; times: number[] }> = [];
  for (let i = 0; i < 60 && days.length < p.daysAhead; i++) {
    const { date, weekday } = localDay(
      new Date(ctx.now.getTime() + i * 86_400_000),
      p.offsetMinutes,
    );
    const times = await freeTimes(ctx, p, date, weekday);
    if (times.length) days.push({ date, times });
  }
  return days;
}

/** Свободные дни и время для календаря в приложении: те же, что бот предложил бы кнопками. */
export async function bookingFreeDays(
  ctx: SlotContext,
): Promise<Array<{ date: string; times: string[] }>> {
  const days = await daysWithTimes(ctx, readParams(ctx));
  return days.map((d) => ({ date: d.date, times: d.times.map(fmtTime) }));
}

async function showDays(ctx: BlockContext, p: Params, prefix?: string): Promise<"wait" | "fail"> {
  const days = await daysWithTimes(ctx, p);
  if (days.length && p.calendar) {
    ctx.conv.vars._booking = { stage: "calendar" };
    ctx.effects.messages.push({
      chatId: ctx.conv.chatId,
      text: (prefix ? prefix + "\n" : "") + ctx.t(TEXT.calendar),
      request: {
        kind: "web_app",
        text: ctx.t(isText(ctx.params.button) ? ctx.params.button : TEXT.open),
        url: `${ctx.appBase}/book?lang=${encodeURIComponent(ctx.conv.lang)}`,
      },
    });
    return "wait";
  }
  const waitButton = p.waitlist
    ? [{ text: ctx.t(TEXT.notify), data: ctx.callback("w"), join: false }]
    : [];
  if (!days.length) {
    ctx.effects.messages.push({
      chatId: ctx.conv.chatId,
      text: ctx.t(TEXT.noSlots),
      ...(p.waitlist ? { buttons: waitButton } : {}),
    });
    // С листом ожидания разговор ещё не закончен: ждём, нажмёт ли он «Сообщить».
    return p.waitlist ? "wait" : "fail";
  }
  ctx.conv.vars._booking = { stage: "day" };
  ctx.effects.messages.push({
    chatId: ctx.conv.chatId,
    text: ctx.t(TEXT.chooseDay),
    columns: 3,
    buttons: [
      ...days.map((d) => ({ text: fmtDate(d.date), data: ctx.callback(`d:${d.date}`) })),
      ...waitButton,
    ],
  });
  return "wait";
}

/** Кто ждёт освободившееся время: где и у кого. Переживает /start. */
export const WAITS = "_waits";
type Waits = Record<string, { step: string; res: string; vars: string }>;
export function waitsOf(conv: Conversation): Waits {
  try {
    return JSON.parse(String(conv.vars[WAITS] ?? "{}")) as Waits;
  } catch {
    return {};
  }
}
const MAX_WAITS = 10;

/** Ставит клиента в ожидание к этому мастеру. Второе нажатие второй очереди не даёт. */
async function joinWaitlist(ctx: BlockContext, p: Params) {
  const res = resourceName(ctx, p);
  const all = waitsOf(ctx.conv);
  if (!Object.values(all).some((w) => w.res === res)) {
    const id = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    await ctx.store.claim(`wait:${res}:${id}`, ctx.conv.chatId);
    ctx.effects.claimed.push(`wait:${res}:${id}`);
    all[id] = { step: ctx.step, res, vars: snapshot(ctx.conv.vars) };
    ctx.conv.vars[WAITS] = JSON.stringify(
      Object.fromEntries(Object.entries(all).slice(-MAX_WAITS)),
    );
  }
  ctx.effects.messages.push({ chatId: ctx.conv.chatId, text: ctx.t(TEXT.willNotify) });
}

/** Больше не ждёт: записался к этому мастеру сам. */
function leaveWaitlist(ctx: BlockContext, res: string) {
  const all = waitsOf(ctx.conv);
  const rest = Object.entries(all).filter(([id, w]) => {
    if (w.res === res) ctx.effects.free.push(`wait:${res}:${id}`);
    return w.res !== res;
  });
  if (rest.length) ctx.conv.vars[WAITS] = JSON.stringify(Object.fromEntries(rest));
  else delete ctx.conv.vars[WAITS];
}

/** Чьё время освобождает этот ключ; null — ключ не от записи. */
export const freedResource = (key: string) =>
  /^booking:(.*):\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.exec(key)?.[1] ?? null;

async function showTimes(
  ctx: BlockContext,
  p: Params,
  date: string,
  prefix?: string,
): Promise<"wait" | "fail"> {
  const weekday = localDay(toUtc(date, 12 * 60, p.offsetMinutes), p.offsetMinutes).weekday;
  const times = await freeTimes(ctx, p, date, weekday);
  if (!times.length) return showDays(ctx, p, prefix);
  ctx.conv.vars._booking = { stage: "time", date };
  ctx.effects.messages.push({
    chatId: ctx.conv.chatId,
    text: (prefix ? prefix + "\n" : "") + ctx.t(TEXT.chooseTime),
    columns: 4,
    buttons: [
      ...times.map((m) => ({
        text: fmtTime(m),
        data: ctx.callback(`t:${date}:${fmtTime(m).replace(":", "")}`),
      })),
      { text: ctx.t(TEXT.back), data: ctx.callback("back") },
    ],
  });
  return "wait";
}

async function book(
  ctx: BlockContext,
  p: Params,
  date: string,
  start: number,
): Promise<"next" | "wait" | "fail"> {
  const d = duration(ctx, p);
  const res = resourceName(ctx, p);
  const weekday = localDay(toUtc(date, 12 * 60, p.offsetMinutes), p.offsetMinutes).weekday;
  // Время должно быть из сетки, в часы работы и не в прошлом: нажатие могло быть подделано или устареть.
  if (!gridTimes(p, ctx.now, date, weekday, d).includes(start))
    return p.calendar
      ? showDays(ctx, p, ctx.t(TEXT.taken))
      : showTimes(ctx, p, date, ctx.t(TEXT.taken));

  const owner = ctx.conv.chatId;
  const keys = keysFor(res, date, start, d, p.stepMinutes);
  // «Занято мной» бывает и при повторе события, поэтому свою прежнюю запись узнаём по списку.
  if (myBookings(ctx.conv, ctx.now).some((b) => b.keys.some((k) => keys.includes(k))))
    return p.calendar
      ? showDays(ctx, p, ctx.t(TEXT.taken))
      : showTimes(ctx, p, date, ctx.t(TEXT.taken));
  const got: string[] = [];
  for (const k of keys) {
    const r = await ctx.store.claim(k, owner);
    if (r === "taken") {
      for (const g of got) await ctx.store.release(g, owner);
      return p.calendar
        ? showDays(ctx, p, ctx.t(TEXT.taken))
        : showTimes(ctx, p, date, ctx.t(TEXT.taken));
    }
    if (r === "claimed") got.push(k);
  }

  const service = p.serviceVar ? ctx.conv.vars[p.serviceVar.split(".")[0]!] : undefined;
  const serviceName =
    service && typeof service === "object"
      ? String((service as Row).name ?? "")
      : String(service ?? "");
  const startsAt = toUtc(date, start, p.offsetMinutes).toISOString();
  const id = `b${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const user = ctx.conv.vars.user;
  const booking: Row = {
    id,
    date,
    time: fmtTime(start),
    starts_at: startsAt,
    duration_min: d,
    resource: res,
    service: serviceName,
    status: "booked",
  };
  delete ctx.conv.vars._booking;
  ctx.conv.vars[p.saveAs] = booking;
  ctx.effects.rows.push({
    table: p.table,
    row: {
      ...booking,
      chat_id: ctx.conv.chatId,
      key: keys[0]!,
      client: user && typeof user === "object" ? (user.name ?? null) : null,
    },
  });
  leaveWaitlist(ctx, res);
  remember(ctx.conv, [
    ...myBookings(ctx.conv, ctx.now),
    {
      id,
      table: p.table,
      at: startsAt,
      keys,
      step: ctx.step,
      res,
      d,
      saveAs: p.saveAs,
      service: serviceName,
      what: [`${fmtDate(date)}, ${fmtTime(start)}`, serviceName].filter(Boolean).join(", "),
    },
  ]);
  return "next";
}

/** Все времена сетки в часы работы и не в прошлом, без учёта занятости. */
function gridTimes(p: Params, now: Date, date: string, weekday: number, d: number): number[] {
  if (!p.workDays.includes(weekday)) return [];
  if (p.off.some(([from, to]) => from <= date && date <= to)) return [];
  const earliest = now.getTime() + p.leadMinutes * 60_000;
  const out: number[] = [];
  for (let m = p.open; m + d <= p.close; m += p.stepMinutes)
    if (
      toUtc(date, m, p.offsetMinutes).getTime() >= earliest &&
      !p.breaks.some(([from, to]) => m < to && from < m + d)
    )
      out.push(m);
  return out;
}

type Text = Partial<Record<string, string>>;
const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((x) => typeof x === "string");

/** Ответ календаря: {"date":"2026-11-10","time":"10:30"}. */
function parseCalendar(data: string): { date: string; minutes: number } | null {
  try {
    const v = JSON.parse(data) as { date?: unknown; time?: unknown };
    if (typeof v.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return null;
    const m = typeof v.time === "string" ? /^(\d{2}):(\d{2})$/.exec(v.time) : null;
    return m ? { date: v.date, minutes: Number(m[1]) * 60 + Number(m[2]) } : null;
  } catch {
    return null;
  }
}

export const bookingSlots: Block = {
  async run(ctx: BlockContext, input?: Inbound) {
    const p = readParams(ctx);
    if (!input) return showDays(ctx, p);
    if (input.kind === "web_app" && p.calendar) {
      const pick = parseCalendar(input.data);
      return pick ? book(ctx, p, pick.date, pick.minutes) : showDays(ctx, p);
    }
    if (input.kind !== "callback") {
      ctx.effects.messages.push({
        chatId: ctx.conv.chatId,
        text: ctx.t({
          ru: "Пожалуйста, выберите вариант кнопкой.",
          kk: "Батырма арқылы таңдаңыз.",
          uz: "Iltimos, tugma orqali tanlang.",
          en: "Please use the buttons.",
          ky: "Баскыч аркылуу тандаңыз.",
        }),
      });
      return "wait";
    }
    const payload = input.data.split(":").slice(2);
    if (payload[0] === "back") return showDays(ctx, p);
    if (payload[0] === "w" && p.waitlist) {
      await joinWaitlist(ctx, p);
      return "wait";
    }
    if (payload[0] === "d" && payload[1] && /^\d{4}-\d{2}-\d{2}$/.test(payload[1]))
      return showTimes(ctx, p, payload[1]);
    if (payload[0] === "t" && payload[1] && payload[2] && /^\d{4}$/.test(payload[2])) {
      const minutes = Number(payload[2].slice(0, 2)) * 60 + Number(payload[2].slice(2));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(payload[1])) return "wait";
      return book(ctx, p, payload[1], minutes);
    }
    return "wait";
  },
};

/** Будущие записи клиента. Переживают /start: иначе отменить было бы нечего. */
export const BOOKED = "_booked";
interface Mine {
  id: string;
  table: string;
  at: string;
  keys: string[];
  /** «05.11, 12:00, Стрижка». */
  what: string;
  /** Для переноса: каким шагом записан, к кому и сколько длится. У давних записей нет. */
  step?: string;
  res?: string;
  d?: number;
  saveAs?: string;
  service?: string;
}

function myBookings(conv: Conversation, now: Date): Mine[] {
  const raw = conv.vars[BOOKED];
  if (typeof raw !== "string") return [];
  return (JSON.parse(raw) as Mine[]).filter((b) => Date.parse(b.at) > now.getTime());
}

function remember(conv: Conversation, list: Mine[]) {
  if (list.length) conv.vars[BOOKED] = JSON.stringify(list);
  else delete conv.vars[BOOKED];
}

/**
 * Отменяет запись клиента: строка получает статус, напоминания снимаются, время освобождается
 * после сохранения разговора. null — такой будущей записи у клиента нет (отменена или прошла).
 */
export function cancelBooking(
  conv: Conversation,
  fx: Effects,
  id: string,
  by: "client" | "seller",
  now: Date,
): string | null {
  const all = myBookings(conv, now);
  const found = all.find((b) => b.id === id);
  if (!found) return null;
  remember(
    conv,
    all.filter((b) => b !== found),
  );
  fx.updates.push({ table: found.table, id, set: { status: "cancelled", cancelled_by: by } });
  for (const key of jobsAbout(conv, id)) fx.jobs.push({ op: "cancel", key });
  fx.free.push(...found.keys);
  return found.what;
}

const MOVE = "_move";
/** Время, в которое можно перенести: свои прежние часы этой записи тоже свободны. */
async function moveTimes(ctx: BlockContext, one: Mine) {
  const params = one.step ? ctx.blockParams(one.step) : null;
  if (!params || !one.res || !one.d) return null;
  const vars = { ...ctx.conv.vars };
  const name = typeof params.resource === "string" ? ownerVar(params.resource) : undefined;
  if (name) {
    // Отпуск мастера мог появиться уже после записи: берём его строку заново.
    const row = await ctx.findRow(
      name,
      (r) => render(String(params.resource), { [name]: r }) === one.res,
    );
    if (row) vars[name] = row;
    else delete vars[name];
  }
  const slot: SlotContext = { ...ctx, params, conv: { ...ctx.conv, vars } };
  const p = readParams(slot);
  const free = async (date: string) => {
    const weekday = localDay(toUtc(date, 720, p.offsetMinutes), p.offsetMinutes).weekday;
    const taken = await ctx.store.claimedKeys(`booking:${one.res}:${date}T`);
    return gridTimes(p, ctx.now, date, weekday, one.d!).filter(
      (m) =>
        toUtc(date, m, p.offsetMinutes).toISOString() !== one.at &&
        !keysFor(one.res!, date, m, one.d!, p.stepMinutes).some(
          (k) => taken.has(k) && !one.keys.includes(k),
        ),
    );
  };
  return { p, free };
}

async function showMoveDays(ctx: BlockContext, one: Mine, prefix = ""): Promise<boolean> {
  const move = await moveTimes(ctx, one);
  const days: string[] = [];
  for (let i = 0; move && i < 60 && days.length < move.p.daysAhead; i++) {
    const at = new Date(ctx.now.getTime() + i * 86_400_000);
    const { date } = localDay(at, move.p.offsetMinutes);
    if ((await move.free(date)).length) days.push(date);
  }
  if (!days.length) return false;
  ctx.conv.vars[MOVE] = one.id;
  ctx.effects.messages.push({
    chatId: ctx.conv.chatId,
    text: prefix + ctx.t(TEXT.chooseDay),
    columns: 3,
    buttons: [
      ...days.map((d) => ({ text: fmtDate(d), data: ctx.callback(`vd:${d}`) })),
      { text: ctx.t(MINE.keep), data: ctx.callback("keep") },
    ],
  });
  return true;
}

async function showMoveTimes(ctx: BlockContext, one: Mine, date: string): Promise<boolean> {
  const times = (await (await moveTimes(ctx, one))?.free(date)) ?? [];
  if (!times.length) return showMoveDays(ctx, one, `${ctx.t(TEXT.taken)}\n`);
  ctx.effects.messages.push({
    chatId: ctx.conv.chatId,
    text: ctx.t(TEXT.chooseTime),
    columns: 4,
    buttons: [
      ...times.map((m) => ({
        text: fmtTime(m),
        data: ctx.callback(`vt:${date.replaceAll("-", "")}:${fmtTime(m).replace(":", "")}`),
      })),
      { text: ctx.t(TEXT.back), data: ctx.callback("v") },
    ],
  });
  return true;
}

/** Переносит запись: новые часы занимает, прежние освобождает, напоминания двигает следом. */
async function moveBooking(ctx: BlockContext, one: Mine, date: string, start: number) {
  const move = await moveTimes(ctx, one);
  if (!move || !(await move.free(date)).includes(start)) return null;
  const keys = keysFor(one.res!, date, start, one.d!, move.p.stepMinutes);
  // Свои часы другой записи тоже заняты: «mine» от хранилища про них не скажет.
  const others = myBookings(ctx.conv, ctx.now).filter((b) => b.id !== one.id);
  if (others.some((b) => b.keys.some((k) => keys.includes(k)))) return null;
  const got: string[] = [];
  for (const k of keys.filter((x) => !one.keys.includes(x))) {
    const r = await ctx.store.claim(k, ctx.conv.chatId);
    if (r === "taken") {
      for (const g of got) await ctx.store.release(g, ctx.conv.chatId);
      return null;
    }
    if (r === "claimed") got.push(k);
  }
  const at = toUtc(date, start, move.p.offsetMinutes).toISOString();
  const set = { date, time: fmtTime(start), starts_at: at, key: keys[0]! };
  const what = [`${fmtDate(date)}, ${set.time}`, one.service].filter(Boolean).join(", ");
  ctx.effects.updates.push({ table: one.table, id: one.id, set });
  ctx.effects.free.push(...one.keys.filter((k) => !keys.includes(k)));
  ctx.effects.jobs.push(
    ...moveJobs(ctx.conv, one.id, Date.parse(at) - Date.parse(one.at), set, ctx.now),
  );
  remember(ctx.conv, [...others, { ...one, at, keys, what }]);
  const own = one.saveAs ? ctx.conv.vars[one.saveAs] : undefined;
  if (own && typeof own === "object" && own.id === one.id)
    ctx.conv.vars[one.saveAs!] = { ...own, ...set };
  return what;
}

const MINE = {
  move: { ru: "Перенести", kk: "Ауыстыру", uz: "Ko'chirish", en: "Move", ky: "Жылдыруу" },
  moved: {
    ru: "Запись перенесена",
    kk: "Жазылу ауыстырылды",
    uz: "Yozuv ko'chirildi",
    en: "The booking is moved",
    ky: "Жазылуу жылдырылды",
  },
  list: {
    ru: "Ваши записи. Нажмите на ту, которую хотите перенести или отменить.",
    kk: "Сіздің жазылуларыңыз. Ауыстырғыңыз не бас тартқыңыз келетінін басыңыз.",
    uz: "Sizning yozuvlaringiz. Ko'chirmoqchi yoki bekor qilmoqchi bo'lganingizni bosing.",
    en: "Your bookings. Press the one you want to move or cancel.",
    ky: "Сиздин жазылууларыңыз. Жылдыргыңыз же жокко чыгаргыңыз келгенин басыңыз.",
  },
  none: {
    ru: "Предстоящих записей нет.",
    kk: "Алдағы жазылулар жоқ.",
    uz: "Kelgusi yozuvlar yo'q.",
    en: "You have no upcoming bookings.",
    ky: "Алдыдагы жазылуулар жок.",
  },
  sure: {
    ru: "Отменить запись",
    kk: "Жазылудан бас тарту керек пе",
    uz: "Yozuv bekor qilinsinmi",
    en: "Cancel this booking",
    ky: "Жазылууну жокко чыгарабызбы",
  },
  yes: {
    ru: "Да, отменить",
    kk: "Иә, бас тарту",
    uz: "Ha, bekor qilish",
    en: "Yes, cancel",
    ky: "Ооба, жокко чыгаруу",
  },
  keep: { ru: "Назад", kk: "Артқа", uz: "Orqaga", en: "Back", ky: "Артка" },
  gone: {
    ru: "Запись отменена",
    kk: "Жазылу тоқтатылды",
    uz: "Yozuv bekor qilindi",
    en: "The booking is cancelled",
    ky: "Жазылуу жокко чыгарылды",
  },
};

/** Блок «booking.mine»: предстоящие записи клиента и их отмена. Параметров нет. */
const whoIs = (ctx: BlockContext) => {
  const user = ctx.conv.vars.user;
  const name = user && typeof user === "object" ? user.name : null;
  return name ? `${name} (${ctx.conv.chatId})` : ctx.conv.chatId;
};

export const bookingMine: Block = {
  async run(ctx: BlockContext, input?: Inbound) {
    const say = (text: string, buttons?: Array<{ text: string; data: string }>) =>
      ctx.effects.messages.push({
        chatId: ctx.conv.chatId,
        text,
        ...(buttons ? { buttons } : {}),
      });
    const mine = myBookings(ctx.conv, ctx.now);
    const back = { text: ctx.t(MINE.keep), data: ctx.callback("keep") };
    const [act, id = "", time = ""] =
      input?.kind === "callback" ? input.data.split(":").slice(2) : [];
    if (act === "keep") return "next";
    const one = mine.find((b) => b.id === id);
    if (act === "x" && one) {
      say(`${ctx.t(MINE.sure)}: ${one.what}?`, [
        ...((await moveTimes(ctx, one))
          ? [{ text: ctx.t(MINE.move), data: ctx.callback("v") }]
          : []),
        { text: ctx.t(MINE.yes), data: ctx.callback(`y:${id}`) },
        back,
      ]);
      ctx.conv.vars[MOVE] = id;
      return "wait";
    }
    const moving = mine.find((b) => b.id === ctx.conv.vars[MOVE]);
    if (act === "v" && moving) {
      if (await showMoveDays(ctx, moving)) return "wait";
      say(ctx.t(TEXT.noSlots));
      return "next";
    }
    if (act === "vd" && moving && /^\d{4}-\d{2}-\d{2}$/.test(id))
      return (await showMoveTimes(ctx, moving, id)) ? "wait" : "next";
    if (act === "vt" && moving && /^\d{8}$/.test(id)) {
      const date = `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6)}`;
      const [, hh, mm] = /^(\d{2})(\d{2})$/.exec(time) ?? [];
      const what = hh ? await moveBooking(ctx, moving, date, Number(hh) * 60 + Number(mm)) : null;
      if (!what)
        return (await showMoveDays(ctx, moving, `${ctx.t(TEXT.taken)}\n`)) ? "wait" : "next";
      delete ctx.conv.vars[MOVE];
      say(`${ctx.t(MINE.moved)}: ${what}.`);
      ctx.effects.ownerNotes.push({ text: ctx.owner.bookingMoved(moving.what, what, whoIs(ctx)) });
      return "next";
    }
    if (act === "y" && one) {
      cancelBooking(ctx.conv, ctx.effects, id, "client", ctx.now);
      say(`${ctx.t(MINE.gone)}: ${one.what}.`);
      ctx.effects.ownerNotes.push({ text: ctx.owner.bookingCancelled(one.what, whoIs(ctx)) });
      return "next";
    }
    if (!mine.length) {
      say(ctx.t(MINE.none));
      return "next";
    }
    say(ctx.t(MINE.list), [
      ...mine.map((b) => ({ text: b.what, data: ctx.callback(`x:${b.id}`) })),
      back,
    ]);
    return "wait";
  },
};
