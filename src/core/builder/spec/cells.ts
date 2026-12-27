import { runFormula } from "./formula";
import type { Field, Lang, LocalText, Table } from "./schema";

type Cell = string | number | boolean | null;
type Row = Record<string, Cell>;

/** Виды столбцов, где вместо значения лежит код варианта, а люди видят слова. */
export const CHOICE_TYPES = ["status", "list", "tag"] as const;
export const isChoice = (f: Field | undefined): f is Field & { options: Option[] } =>
  !!f?.options && (CHOICE_TYPES as readonly string[]).includes(f.type);
export type Option = NonNullable<Field["options"]>[number];

const say = (text: LocalText, lang: Lang) =>
  text[lang] ?? text.ru ?? Object.values(text).find(Boolean) ?? "";

/** Метки одной клетки: коды через запятую. */
export const tagsOf = (v: Cell | undefined): string[] =>
  String(v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** Клетка словами: код варианта превращается в его название, остальное как есть. */
export function cellWords(f: Field | undefined, v: Cell | undefined, lang: Lang): Cell {
  if (v === undefined || v === null) return null;
  if (!isChoice(f)) return v;
  const word = (code: string) => {
    const o = f.options.find((x) => x.value === code);
    return o ? say(o.text, lang) : code;
  };
  return f.type === "tag" ? tagsOf(v).map(word).join(", ") : word(String(v));
}

/** Строка вместе со столбцами, которые считаются сами. Хранить их не нужно: пересчитаем.
 * blank — в панели: пока считать не из чего, клетка пустая, а не ноль. */
export function withCalc(table: Table | undefined, row: Row, blank = false): Row {
  const out = { ...row };
  for (const [key, f] of Object.entries(table?.fields ?? {}))
    if (f.type === "calc") {
      const expr = f.expr ?? "";
      const from = [...expr.matchAll(/\{([^{}.]+)\}/g)].map((m) => out[m[1]!] ?? "");
      out[key] = blank && from.length && from.every((v) => v === "") ? null : runFormula(expr, out);
    }
  return out;
}

/** Строка для людей: коды вариантов словами. */
export function rowWords(table: Table | undefined, row: Row, lang: Lang): Row {
  const out = { ...row };
  for (const [key, f] of Object.entries(table?.fields ?? {}))
    if (isChoice(f) && key in out) out[key] = cellWords(f, out[key], lang);
  return out;
}

/** Каким статусом начинается новая строка: первый вариант столбца. */
export function firstStatus(table: Table | undefined): Row {
  const out: Row = {};
  for (const [key, f] of Object.entries(table?.fields ?? {}))
    if (f.type === "status" && f.options?.[0]) out[key] = f.options[0].value;
  return out;
}

/** Значение для столбца с вариантами: слово, которое ответил клиент, становится кодом варианта. */
export function cellCode(f: Field | undefined, v: Cell): Cell {
  if (!isChoice(f) || v === null) return v;
  const plain = (s: string) => s.trim().toLowerCase();
  const code = (word: string) =>
    f.options.find(
      (o) => o.value === word || Object.values(o.text).some((x) => plain(x) === plain(word)),
    )?.value ?? word;
  return f.type === "tag" ? tagsOf(v).map(code).join(", ") : code(String(v).trim());
}

const YES = ["1", "да", "yes", "true", "иә", "ha", "ооба"];

/**
 * Что человек вписал в клетку руками или в Excel, по виду столбца. undefined — так записать
 * нельзя: буквы в цене, вариант, которого нет, адрес без https.
 */
export function readCell(f: Pick<Field, "type" | "options">, raw: string): Cell | undefined {
  const v = raw.trim();
  if (f.type === "calc") return undefined;
  if (!v) return null;
  switch (f.type) {
    case "number":
    case "money": {
      const n = Number(v.replace(/[\s\u00a0\u202f₸₽$]/g, "").replace(",", "."));
      return Number.isFinite(n) ? n : undefined;
    }
    case "bool":
      return YES.includes(v.toLowerCase());
    case "link":
      return /^https?:\/\/[^\s]+\.[^\s]+$/i.test(v) ? v : undefined;
    case "status":
    case "list":
    case "tag": {
      const code = String(cellCode(f as Field, v));
      const known = new Set(f.options?.map((o) => o.value));
      return (f.type === "tag" ? tagsOf(code) : [code]).every((c) => known.has(c))
        ? code
        : undefined;
    }
    default:
      return v;
  }
}
