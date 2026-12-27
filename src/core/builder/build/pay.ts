import type { BotSpec, Field, FieldType, LocalText, Step, Table } from "../spec";
import { freeId } from "./edit";
import { starter, starterOne, type StarterKey } from "./starter";

/** Расчёт перед оплатой: таблицы кодов, способы получить заказ и связь со счётом. */

/** Способ получить заказ в блоке pay.terms. */
export interface Way {
  text: LocalText;
  price: number;
  freeFrom?: number;
  ask?: "none" | "address";
}
export const MAX_WAYS = 8;
export const MAX_TIPS = 5;

/** Столбцы, по которым бот узнаёт промокод и сертификат. */
export const PROMO_FIELDS = ["code", "percent", "amount", "limit", "until"];
export const GIFT_FIELDS = ["code", "amount", "left", "currency", "until", "status"];

type Cols = Array<[string, FieldType, StarterKey]>;
const fieldsOf = (spec: BotSpec, cols: Cols): Record<string, Field> =>
  Object.fromEntries(cols.map(([k, type, label]) => [k, { type, label: starter(spec, label) }]));

function withTable(
  spec: BotSpec,
  prefix: string,
  must: string[],
  make: () => Table,
): { spec: BotSpec; key: string } {
  const known = Object.entries(spec.tables).find(([, t]) => must.every((f) => t.fields[f]))?.[0];
  if (known) return { spec, key: known };
  const key = Object.hasOwn(spec.tables, prefix) ? freeId(spec.tables, prefix) : prefix;
  return { spec: { ...spec, tables: { ...spec.tables, [key]: make() } }, key };
}

/** Таблица промокодов: её ведёт владелец. Первая строка с пробелом вместо кода: сама не сработает. */
export const promoTable = (spec: BotSpec) =>
  withTable(spec, "promo", ["code", "percent"], () => ({
    label: starter(spec, "promo"),
    fields: fieldsOf(spec, [
      ["code", "text", "code"],
      ["percent", "number", "percent"],
      ["amount", "money", "off"],
      ["limit", "number", "limit"],
      ["until", "date", "until"],
    ]),
    rows: [{ code: starterOne(spec, "promoCode"), percent: 10, amount: null }],
  }));

/** Таблица сертификатов: строки заводит бот, когда сертификат оплачен. */
export const giftTable = (spec: BotSpec) =>
  withTable(spec, "gifts", ["code", "left"], () => ({
    label: starter(spec, "gifts"),
    fields: fieldsOf(spec, [
      ["code", "text", "code"],
      ["amount", "money", "total"],
      ["left", "money", "left"],
      ["until", "date", "until"],
      ["status", "text", "status"],
    ]),
  }));

/** Новый способ получить заказ: сперва самовывоз, потом доставка с адресом. */
export const newWay = (spec: BotSpec, list: Way[]): Way =>
  list.length
    ? { text: starter(spec, "courier"), price: 1000, ask: "address" }
    : { text: starter(spec, "pickup"), price: 0 };

/** Способы, которые бот поймёт; null — в них ошибка. */
export function readWays(value: unknown): Way[] | null {
  if (!Array.isArray(value) || value.length > MAX_WAYS) return null;
  const sum = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
  const list = value as Way[];
  if (list.some((w) => !sum(w.price) || (w.freeFrom !== undefined && !sum(w.freeFrom))))
    return null;
  return list.map(({ text, price, freeFrom, ask }) => ({
    text,
    price,
    ...(freeFrom ? { freeFrom } : {}),
    ...(ask === "address" ? { ask } : {}),
  }));
}

/** «5, 10, 15»: проценты чаевых; null — не числа или их слишком много. */
export function readTips(value: string): number[] | null {
  const parts = value.split(/[,;\s]+/).filter(Boolean);
  const list = parts.map((x) => Number(x.replace("%", "")));
  if (list.length > MAX_TIPS || list.some((n) => !Number.isInteger(n) || n < 1 || n > 100))
    return null;
  return [...new Set(list)];
}

type Block = Extract<Step, { type: "block" }>;
/** Блок, который берёт деньги, а не только считает. */
export const takesMoney = (s: Step | undefined): s is Block =>
  s?.type === "block" && (s.block === "pay.transfer" || s.block === "pay.invoice");

const billOf = (s: Block) => String(s.params?.saveAs ?? "bill");

/** Счёт берёт валюту расчёта: иначе клиент увидит одну сумму, а заплатит другую. */
export function syncCurrency(spec: BotSpec, id: string, currency: string): BotSpec {
  const step = spec.steps[id];
  if (step?.type !== "block") return spec;
  const bill =
    step.block === "pay.terms"
      ? billOf(step)
      : /^\{(.+)\.now\}$/.exec(String(step.params?.amount))?.[1];
  if (!bill) return spec;
  const linked = (s: Step): s is Block =>
    (takesMoney(s) && s.params?.amount === `{${bill}.now}`) ||
    (s.type === "block" && s.block === "pay.terms" && billOf(s) === bill);
  const steps = Object.entries(spec.steps).map(([k, s]) => [
    k,
    linked(s) ? { ...s, params: { ...s.params, currency } } : s,
  ]);
  return { ...spec, steps: Object.fromEntries(steps) };
}

/** Расчёт убирают: счёт за ним снова берёт ту сумму, с которой расчёт начинался. */
export function withoutTerms(spec: BotSpec, id: string): BotSpec {
  const gone = spec.steps[id];
  if (gone?.type !== "block" || gone.block !== "pay.terms") return spec;
  const now = `{${billOf(gone)}.now}`;
  const steps = Object.entries(spec.steps).map(([k, s]) => [
    k,
    takesMoney(s) && s.params?.amount === now
      ? { ...s, params: { ...s.params, amount: gone.params?.amount } }
      : s,
  ]);
  return { ...spec, steps: Object.fromEntries(steps) };
}
