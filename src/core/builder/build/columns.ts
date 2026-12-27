import type { BotSpec, Field, FieldType, Lang, LocalText, Table } from "../spec";
import { runFormula } from "../spec/formula";
import type { Option } from "../spec/cells";
import { freeId } from "./edit";
import { everyLang } from "./screen";
import { starter, type StarterKey } from "./starter";

/** Столбцы с вариантами, расчётом и ссылкой: как их заводят и правят. null — так нельзя. */

export const COLORS = ["gray", "blue", "green", "yellow", "red"] as const;
export type Color = (typeof COLORS)[number];
export const MAX_OPTIONS = 30;

const withField = (spec: BotSpec, table: string, key: string, field: Field): BotSpec => {
  const t = spec.tables[table]!;
  return {
    ...spec,
    tables: { ...spec.tables, [table]: { ...t, fields: { ...t.fields, [key]: field } } },
  };
};

/** Кто заводит строки таблицы: от этого зависит, какие у неё статусы. */
export function tableRole(spec: BotSpec, table: string): "booking" | "order" | "money" | "own" {
  for (const s of Object.values(spec.steps)) {
    if (s.type !== "block") continue;
    const named = (key: string, usual: string) =>
      typeof s.params?.[key] === "string" ? s.params[key] : usual;
    if (s.block === "booking.slots" && named("table", "bookings") === table) return "booking";
    if (s.block === "shop.cart" && named("ordersTable", "orders") === table) return "order";
    if (s.block === "ticket.issue" && named("table", "tickets") === table) return "money";
    if (s.block === "gift.issue" && named("table", "gifts") === table) return "money";
  }
  return table === "invoices" || spec.payments?.table === table ? "money" : "own";
}

type Status = { value: string; text: StarterKey; color: Color; say?: StarterKey };
const ST: Record<string, Status> = {
  new: { value: "new", text: "stNew", color: "blue" },
  booked: { value: "booked", text: "stBooked", color: "blue" },
  paid: { value: "paid", text: "stPaid", color: "green" },
  work: { value: "work", text: "stWork", color: "yellow", say: "sayWork" },
  done: { value: "done", text: "stDone", color: "green", say: "sayDone" },
  came: { value: "done", text: "stCame", color: "green" },
  missed: { value: "missed", text: "stMissed", color: "gray" },
  cancelled: { value: "cancelled", text: "stCancelled", color: "red", say: "sayCancelled" },
};
const ROLE_STATUSES = {
  // Об отмене записи бот пишет сам, со временем.
  booking: [ST.booked!, ST.came!, ST.missed!, { ...ST.cancelled!, say: undefined }],
  order: [ST.new!, ST.paid!, ST.work!, ST.done!, ST.cancelled!],
  own: [ST.new!, ST.work!, ST.done!, ST.cancelled!],
};

/** Обычные статусы этой таблицы на языках бота. */
export const usualStatuses = (spec: BotSpec, role: keyof typeof ROLE_STATUSES): Option[] =>
  ROLE_STATUSES[role].map(({ value, text, color, say }) => ({
    value,
    color,
    text: starter(spec, text),
    ...(say ? { say: starter(spec, say) } : {}),
  }));

/** Столбец «Статус» с готовым путём от «новой» до «готово». */
export function addStatus(spec: BotSpec, table: string): BotSpec | null {
  const t = spec.tables[table];
  const role = tableRole(spec, table);
  if (!t || role === "money" || Object.values(t.fields).some((f) => f.type === "status"))
    return null;
  // Записи и заказы бот ведёт по своему столбцу status: другого имени он не знает.
  const key =
    role === "own" && Object.hasOwn(t.fields, "status") ? freeId(t.fields, "status") : "status";
  return withField(spec, table, key, {
    type: "status",
    label: starter(spec, "status"),
    options: usualStatuses(spec, role),
  });
}

const NUMERIC: readonly FieldType[] = ["number", "money", "calc"];

/** Описание нового столбца: вид с вариантами приходит уже с ними, расчёт с формулой. */
export function newField(
  spec: BotSpec,
  type: FieldType,
  label: LocalText,
  table: Table | null,
  ref?: string,
): Field | null {
  if (type === "status") return { type, label, options: usualStatuses(spec, "own") };
  if (type === "list" || type === "tag")
    return {
      type,
      label,
      options: [
        { value: "option_1", text: starter(spec, "optionA"), color: "blue" },
        { value: "option_2", text: starter(spec, "optionB"), color: "green" },
      ],
    };
  if (type === "ref") return ref && Object.hasOwn(spec.tables, ref) ? { type, label, ref } : null;
  if (type === "calc") {
    const nums = Object.entries(table?.fields ?? {}).filter(([, f]) => NUMERIC.includes(f.type));
    if (!nums.length) return null;
    return {
      type,
      label,
      expr: nums
        .slice(0, 2)
        .map(([k]) => `{${k}}`)
        .join(" * "),
    };
  }
  return { type, label };
}

const choiceField = (spec: BotSpec, table: string, key: string) => {
  const f = spec.tables[table]?.fields[key];
  return f?.options ? { ...f, options: f.options } : null;
};
const own = (spec: BotSpec, table: string, key: string, value: string) => {
  // Эти статусы бот ставит и читает сам: их можно назвать по-своему, но не убрать.
  const role = tableRole(spec, table);
  if (key !== "status" || (role !== "booking" && role !== "order")) return false;
  return ["booked", "new", "paid", "cancelled"].includes(value);
};
export const canDropOption = (spec: BotSpec, table: string, key: string, value: string) =>
  (choiceField(spec, table, key)?.options.length ?? 0) > 1 && !own(spec, table, key, value);

export function addOption(spec: BotSpec, table: string, key: string, text: string): BotSpec | null {
  const f = choiceField(spec, table, key);
  if (!f || !text.trim() || f.options.length >= MAX_OPTIONS) return null;
  const used = Object.fromEntries(f.options.map((o) => [o.value, true]));
  const option: Option = {
    value: freeId(used, "option"),
    text: everyLang(spec, text.trim()),
    color: COLORS[f.options.length % COLORS.length]!,
  };
  return withField(spec, table, key, { ...f, options: [...f.options, option] });
}

export function dropOption(spec: BotSpec, table: string, key: string, value: string) {
  const f = choiceField(spec, table, key);
  if (!f || !canDropOption(spec, table, key, value)) return null;
  return withField(spec, table, key, {
    ...f,
    options: f.options.filter((o) => o.value !== value),
  });
}

/** Вариант выше или ниже: порядок виден на доске, а первый статус получает новая строка. */
export function moveOption(
  spec: BotSpec,
  table: string,
  key: string,
  value: string,
  by: -1 | 1,
): BotSpec | null {
  const f = choiceField(spec, table, key);
  const at = f?.options.findIndex((o) => o.value === value) ?? -1;
  if (!f || at < 0 || !f.options[at + by]) return null;
  const options = [...f.options];
  [options[at], options[at + by]] = [options[at + by]!, options[at]!];
  return withField(spec, table, key, { ...f, options });
}

export function editOption(
  spec: BotSpec,
  table: string,
  key: string,
  value: string,
  part: { text?: [Lang, string]; say?: [Lang, string]; color?: Color },
): BotSpec | null {
  const f = choiceField(spec, table, key);
  const old = f?.options.find((o) => o.value === value);
  if (!f || !old) return null;
  const next = { ...old };
  if (part.color) next.color = part.color;
  if (part.text) {
    if (!part.text[1].trim()) return null;
    next.text = { ...old.text, [part.text[0]]: part.text[1].trim() };
  }
  if (part.say) {
    const [lang, line] = part.say;
    const say: LocalText = old.say ? { ...old.say, [lang]: line } : everyLang(spec, line);
    // Без слов на всех языках бот о статусе молчит.
    if (Object.values(say).every((x) => !x?.trim())) delete next.say;
    else next.say = say;
  }
  return withField(spec, table, key, {
    ...f,
    options: f.options.map((o) => (o.value === value ? next : o)),
  });
}

/** Формула столбца. null — не считается или зовёт столбец, которого нет. */
export function setExpr(spec: BotSpec, table: string, key: string, expr: string): BotSpec | null {
  const t = spec.tables[table];
  const f = t?.fields[key];
  const v = expr.trim();
  if (!t || f?.type !== "calc" || !v || v.length > 300 || runFormula(v, {}) === null) return null;
  const names = [...v.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]!);
  if (names.some((n) => n === key || !Object.hasOwn(t.fields, n))) return null;
  return withField(spec, table, key, { ...f, expr: v });
}

/** Строки, которые бот может сам менять и убирать: те, что записал шаг «Запись в таблицу». */
export const changeable = (spec: BotSpec): string[] => [
  ...new Set(
    Object.values(spec.steps).flatMap((s) =>
      s.type === "save" && tableRole(spec, s.table) === "own" ? [s.table] : [],
    ),
  ),
];

/** Таблицы, где есть что искать: свои и те, что ведёт бот, кроме денег. */
export const findable = (spec: BotSpec): string[] =>
  Object.keys(spec.tables).filter((k) => tableRole(spec, k) !== "money");

/** Таблицам, которые ведёт бот, сразу нужен статус: по нему видно, что с заявкой. */
export function withStatuses(spec: BotSpec, only: string[] = Object.keys(spec.tables)): BotSpec {
  const own = changeable(spec);
  return only
    .filter((k) => own.includes(k) || ["booking", "order"].includes(tableRole(spec, k)))
    .reduce((out, k) => addStatus(out, k) ?? out, spec);
}
