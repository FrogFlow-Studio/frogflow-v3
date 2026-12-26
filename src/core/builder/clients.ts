import type { Conversation, Row, Vars } from "./engine";
import { ASSIGNED, GONE, OFF, PAID, PATH, SEEN, SINCE, SOURCE } from "./engine/engine";
import { stepOrder } from "./build/edit";
import type { BotSpec, Lang } from "./spec";

/** Клиенты бота из конструктора: чистая часть, общая у сервера и экрана. */

/** Кого показать или кому разослать. Пустой отбор — все. */
export interface ClientFilter {
  /** Метка клиента. */
  tag?: string | undefined;
  /** Платил ли хоть раз. */
  bought?: "yes" | "no" | undefined;
  lang?: Lang | undefined;
  /** Писал за последние N дней или, наоборот, молчит дольше. */
  seen?: { days: number; than: "less" | "more" } | undefined;
  /** Код ссылки, по которой пришёл; "" — пришёл сам. */
  source?: string | undefined;
}

export interface BotClient {
  chat: string;
  name: string | null;
  lang: string;
  /** operator — бот молчит, клиент ждёт человека. */
  mode: "bot" | "operator";
  since: string | null;
  seen: string | null;
  source: string | null;
  tags: string[];
  /** Логин сотрудника, за которым закреплён. */
  to: string | null;
  paid: { count: number; sums: Array<{ currency: string; amount: number }> };
  /** Отписан от рассылок. */
  off: boolean;
  /** Остановил бота. */
  gone: boolean;
}

const text = (v: unknown) => (typeof v === "string" && v ? v : null);
const obj = (v: unknown): Row =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Row) : {};

export const paidOf = (vars: Vars): BotClient["paid"] => {
  const p = obj(vars[PAID]);
  return {
    count: Number(p.n ?? 0),
    sums: Object.entries(p).flatMap(([currency, v]) =>
      /^[A-Z]{3}$/.test(currency) && Number(v) > 0 ? [{ currency, amount: Number(v) }] : [],
    ),
  };
};

export function clientOfRow(
  c: Pick<Conversation, "lang" | "mode" | "vars"> & { chat: string },
): BotClient {
  const { vars } = c;
  return {
    chat: c.chat,
    name: text(obj(vars.user).name),
    lang: c.lang,
    mode: c.mode,
    since: text(vars[SINCE]),
    seen: text(vars[SEEN]),
    source: text(vars[SOURCE]),
    tags: Object.entries(obj(vars.tags)).flatMap(([k, v]) => (v === true ? [k] : [])),
    to: text(vars[ASSIGNED]),
    paid: paidOf(vars),
    off: vars[OFF] === true,
    gone: vars[GONE] === true,
  };
}

/* ── воронка и источники ────────────────────────────────────────────── */

/** Что нужно знать о клиенте для отчётов. */
export interface Visit {
  path: string | null;
  waiting: string | null;
  source: string | null;
  paid: Row | null;
}

export interface FunnelStep {
  id: string;
  /** Сколько людей дошли до шага. */
  reached: number;
  /** Сколько остановились на нём; у конца разговора — сколько до него дошли последним. */
  stopped: number;
}

/** Сколько людей дошло до каждого шага, в порядке от начала. Недостижимые шаги не показываем. */
export function funnelOf(spec: BotSpec, visits: Visit[]): { people: number; steps: FunnelStep[] } {
  const reached = new Map<string, number>();
  const stopped = new Map<string, number>();
  for (const v of visits) {
    const path = (v.path ?? "").split(",").filter(Boolean);
    for (const id of path) reached.set(id, (reached.get(id) ?? 0) + 1);
    // Кто хоть раз дошёл до конца, того бот не потерял, даже если человек потом открыл меню снова.
    const end = path.filter((id) => spec.steps[id]?.type === "end").at(-1);
    const last = end ?? v.waiting ?? path.at(-1);
    if (last) stopped.set(last, (stopped.get(last) ?? 0) + 1);
  }
  return {
    people: visits.length,
    steps: stepOrder(spec)
      .filter(({ id, depth }) => depth !== null || reached.has(id))
      .map(({ id }) => ({ id, reached: reached.get(id) ?? 0, stopped: stopped.get(id) ?? 0 })),
  };
}

export interface SourceRow {
  /** null — пришёл сам. */
  source: string | null;
  people: number;
  buyers: number;
  sums: Array<{ currency: string; amount: number }>;
}

export function sourcesOf(visits: Visit[]): SourceRow[] {
  const by = new Map<string | null, SourceRow>();
  for (const v of visits) {
    const source = v.source ?? null;
    const row = by.get(source) ?? { source, people: 0, buyers: 0, sums: [] };
    row.people++;
    const paid = paidOf({ [PAID]: v.paid ?? {} } as Vars);
    if (paid.count) row.buyers++;
    for (const { currency, amount } of paid.sums) {
      const have = row.sums.find((x) => x.currency === currency);
      if (have) have.amount += amount;
      else row.sums.push({ currency, amount });
    }
    by.set(source, row);
  }
  return [...by.values()].sort((a, b) => b.people - a.people);
}

export const VISIT_COLUMNS = `path:vars->>${PATH}, waiting, source:vars->>${SOURCE}, paid:vars->${PAID}`;
