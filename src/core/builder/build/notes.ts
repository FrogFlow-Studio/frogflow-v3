import type { BotSpec, Lang } from "../spec";
import { stepOrder } from "./edit";

/** Названия шагов, заметки владельца и поиск. Клиент ничего из этого не видит. */
export type Note = NonNullable<BotSpec["notes"]>[string];

const without = <T>(all: Record<string, T> | undefined, id: string): Record<string, T> => {
  const { [id]: _, ...rest } = all ?? {};
  return rest;
};

const withPart = <K extends "notes" | "map">(
  spec: BotSpec,
  key: K,
  part: NonNullable<BotSpec[K]>,
): BotSpec => {
  const { [key]: _, ...rest } = spec;
  return (Object.keys(part).length ? { ...rest, [key]: part } : rest) as BotSpec;
};

/** Название или заметка шага; пустая строка их убирает. */
export function setNote(spec: BotSpec, id: string, change: Partial<Note>): BotSpec | null {
  if (!spec.steps[id]) return null;
  const next = Object.fromEntries(
    Object.entries({ ...spec.notes?.[id], ...change }).flatMap(([k, v]) => {
      const text = (v ?? "").slice(0, k === "name" ? 60 : 500);
      return text.trim() ? [[k, text]] : [];
    }),
  ) as Note;
  const rest = without(spec.notes, id);
  return withPart(spec, "notes", Object.keys(next).length ? { ...rest, [id]: next } : rest);
}

/** Место шага на карте; null — вернуть все шаги на обычные места. */
export function setSpot(
  spec: BotSpec,
  id: string | null,
  at?: { x: number; y: number },
): BotSpec | null {
  if (id === null) return withPart(spec, "map", {});
  if (!spec.steps[id] || !at) return null;
  const fit = (n: number) => Math.round(Math.min(Math.max(n, 0), 20_000));
  return withPart(spec, "map", { ...spec.map, [id]: { x: fit(at.x), y: fit(at.y) } });
}

/** Подписи и места шагов, которых больше нет: новый шаг под тем же номером их не наследует. */
export function dropOrphans(spec: BotSpec): BotSpec {
  let out = spec;
  for (const key of ["notes", "map"] as const) {
    const part = spec[key];
    if (!part || Object.keys(part).every((id) => Object.hasOwn(spec.steps, id))) continue;
    out = withPart(
      out,
      key,
      Object.fromEntries(Object.entries(part).filter(([id]) => Object.hasOwn(spec.steps, id))),
    );
  }
  return out;
}

/** Описание без пометок владельца: то, от чего зависит, как бот отвечает клиенту. */
export function bareSpec(spec: BotSpec): BotSpec {
  const { notes: _n, map: _m, ...rest } = spec;
  return rest;
}

const flat = (s: string) => s.toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ").trim();

/** Все слова шага: тексты, подписи кнопок, варианты, название и заметка. */
function words(spec: BotSpec, id: string): string[] {
  const out: string[] = Object.values(spec.notes?.[id] ?? {});
  const langs = new Set<string>(["ru", "kk", "uz", "en", "ky"] satisfies Lang[]);
  const look = (v: unknown, key: string): void => {
    if (typeof v === "string") {
      if (langs.has(key) || key === "expr" || key === "name" || key === "phone") out.push(v);
      return;
    }
    if (typeof v !== "object" || v === null) return;
    for (const [k, x] of Object.entries(v)) look(x, k);
  };
  look(spec.steps[id], "");
  return out;
}

export interface Found {
  id: string;
  /** Кусок текста с найденным словом. */
  part: string;
}

/** Шаги, где встречаются все слова запроса, в порядке разговора. */
export function searchSteps(spec: BotSpec, query: string): Found[] {
  const need = flat(query);
  if (!need) return [];
  return stepOrder(spec).flatMap(({ id }) => {
    const hit = words(spec, id).find((w) => flat(w).includes(need));
    if (hit === undefined) return [];
    const line = hit.replace(/\s+/g, " ").trim();
    const at = Math.max(0, flat(line).indexOf(need) - 20);
    return [{ id, part: `${at ? "…" : ""}${line.slice(at, at + 80)}` }];
  });
}

export const noteName = (spec: BotSpec, id: string): string | undefined => spec.notes?.[id]?.name;
