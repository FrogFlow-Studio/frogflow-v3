import type { Commit, Conversation, Row, Vars } from "./types";

/**
 * Снимок заказа. Оплата и напоминание приходят позже, когда клиент мог начать заново или
 * оформить следующий заказ, поэтому счёт и задача хранят переменные такими, какими они были.
 */

/** Выбранные места: служебная переменная, но без неё оплату не связать с бронью. */
const PICKED = "_picked";
/** Снимки отложенных задач: ключ задачи → когда и с чем запустить. */
const LATER = "_later";
/** Задача давно прошла или отменена без следа: снимок больше не нужен. */
const KEEP_MS = 24 * 3600_000;

/**
 * Своё у клиента и у платежа: имя в Telegram свежее из события, оплату ставит сама оплата, а метки
 * и счётчики живут дальше заказа, старые значения их затирать не должны.
 */
const OWN = new Set(["user", "payment", "tags", "calc"]);

const keep = (key: string) => key === PICKED || (!key.startsWith("_") && !OWN.has(key));

export const snapshot = (vars: Vars): string =>
  JSON.stringify(Object.fromEntries(Object.entries(vars).filter(([k]) => keep(k))));

function parse<T extends object>(raw: unknown): T | null {
  if (typeof raw !== "string") return null;
  try {
    const v: unknown = JSON.parse(raw);
    return typeof v === "object" && v !== null ? (v as T) : null;
  } catch {
    return null;
  }
}

/**
 * Кладёт снимок поверх переменных разговора. Возвращает функцию, которая возвращает всё как
 * было, кроме того, что изменила сама цепочка шагов.
 */
export function overlay(conv: Conversation, raw: unknown): () => void {
  const saved = parse<Vars>(raw);
  if (!saved) return () => {};
  const own = { ...conv.vars };
  Object.assign(conv.vars, saved);
  return () => {
    for (const [key, value] of Object.entries(saved)) {
      if (JSON.stringify(conv.vars[key]) !== JSON.stringify(value)) continue;
      if (own[key] === undefined) delete conv.vars[key];
      else conv.vars[key] = own[key];
    }
  };
}

/** Повтор по расписанию: чей это шаг, какой день месяца задуман и сколько раз осталось. */
export interface Every {
  id: string;
  day: number;
  left?: number;
}
type Waiting = { at: string; vars: string; every?: Every; step?: string };
type Later = Record<string, Waiting>;

/** Запоминает переменные для новых задач и забывает отменённые. */
export function noteJobs(conv: Conversation, jobs: Commit["jobs"], now: Date) {
  if (!jobs.length) return;
  const all = parse<Later>(conv.vars[LATER]) ?? {};
  const old = now.getTime() - KEEP_MS;
  const next: Later = Object.fromEntries(
    Object.entries(all).filter(([, x]) => x.every || Date.parse(x.at) > old),
  );
  for (const j of jobs)
    if (j.op === "cancel") delete next[j.key];
    else
      next[j.job.key] = {
        at: j.job.at,
        vars: j.vars ?? snapshot(conv.vars),
        step: j.job.step,
      };
  if (Object.keys(next).length) conv.vars[LATER] = JSON.stringify(next);
  else delete conv.vars[LATER];
}

/** Задача с повтором: снимок остаётся тем же, что при постановке. */
export function keepLater(conv: Conversation, key: string, entry: Partial<Waiting>) {
  const all = parse<Later>(conv.vars[LATER]) ?? {};
  all[key] = { at: "", vars: "{}", ...all[key], ...entry };
  conv.vars[LATER] = JSON.stringify(all);
}

/** Все задачи шага: под самим ключом и по одной на каждую дату. */
export const jobsOf = (conv: Conversation, key: string): string[] => [
  key,
  ...Object.keys(parse<Later>(conv.vars[LATER]) ?? {}).filter((k) => k.startsWith(`${key}:`)),
];

/** Задачи, поставленные при этой записи: её номер лежит в их снимке. */
export const jobsAbout = (conv: Conversation, id: string): string[] =>
  Object.entries(parse<Later>(conv.vars[LATER]) ?? {})
    .filter(([, x]) =>
      Object.values(parse<Vars>(x.vars) ?? {}).some(
        (v) => typeof v === "object" && v !== null && v.id === id,
      ),
    )
    .map(([key]) => key);

/**
 * Запись перенесли на by миллисекунд: напоминания о ней едут следом и говорят о новом времени.
 * Чей срок уже прошёл, снимаем: напоминать задним числом нечего.
 */
export function moveJobs(
  conv: Conversation,
  id: string,
  by: number,
  set: Row,
  now: Date,
): Commit["jobs"] {
  const all = parse<Later>(conv.vars[LATER]) ?? {};
  return jobsAbout(conv, id).map((key) => {
    const { at, step, vars } = all[key]!;
    const next = Date.parse(at) + by;
    if (!step || !(next > now.getTime())) return { op: "cancel", key };
    const moved = Object.fromEntries(
      Object.entries(parse<Vars>(vars) ?? {}).map(([k, v]) => [
        k,
        typeof v === "object" && v !== null && v.id === id ? { ...v, ...set } : v,
      ]),
    );
    const job = { key, chatId: conv.chatId, step, at: new Date(next).toISOString() };
    return { op: "put", job, vars: JSON.stringify(moved) };
  });
}

/** Снимок сработавшей задачи; второй раз он не нужен. */
export function takeLater(conv: Conversation, key: string): Waiting | null {
  const all = parse<Later>(conv.vars[LATER]);
  const found = all?.[key];
  if (!all || !found) return null;
  delete all[key];
  if (Object.keys(all).length) conv.vars[LATER] = JSON.stringify(all);
  else delete conv.vars[LATER];
  return found;
}

/** Переменная из снимка счёта. */
export const savedVar = (inv: Row, key: string) => parse<Vars>(inv.vars)?.[key];
