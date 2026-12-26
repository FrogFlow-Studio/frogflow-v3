import type { BotSpec } from "../spec";

/**
 * Отмена и повтор правок на экране. Набор текста подряд — одна правка: иначе «Отменить»
 * стирало бы по букве. Хранит сами описания: они неизменяемые, общие части не копируются.
 */
export interface History {
  past: BotSpec[];
  now: BotSpec;
  future: BotSpec[];
  /** Что правили последним и когда: по ним склеиваем набор текста. */
  last: { mark: string; at: number } | null;
}

export const MAX_STEPS = 100;
/** Пауза дольше — это уже другая правка. */
export const TYPING_MS = 1200;

export const startHistory = (spec: BotSpec): History => ({
  past: [],
  now: spec,
  future: [],
  last: null,
});

/** Место, где изменился текст, если изменился только он; иначе null — отдельная правка. */
export function typedAt(a: unknown, b: unknown, path = ""): string | null {
  if (typeof a === "string" && typeof b === "string") return path;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return null;
  const [ka, kb] = [Object.keys(a), Object.keys(b)];
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return null;
  const changed = ka.filter(
    (k) => (a as Record<string, unknown>)[k] !== (b as Record<string, unknown>)[k],
  );
  const real = changed.filter(
    (k) =>
      JSON.stringify((a as Record<string, unknown>)[k]) !==
      JSON.stringify((b as Record<string, unknown>)[k]),
  );
  if (real.length !== 1) return null;
  const k = real[0]!;
  return typedAt(
    (a as Record<string, unknown>)[k],
    (b as Record<string, unknown>)[k],
    `${path}/${k}`,
  );
}

export function record(h: History, next: BotSpec, at: number): History {
  if (next === h.now || JSON.stringify(next) === JSON.stringify(h.now)) return h;
  const mark = typedAt(h.now, next);
  const glue =
    mark !== null && h.last?.mark === mark && at - h.last.at < TYPING_MS && h.past.length > 0;
  return {
    past: glue ? h.past : [...h.past, h.now].slice(-MAX_STEPS),
    now: next,
    future: [],
    last: mark === null ? null : { mark, at },
  };
}

export const undo = (h: History): History =>
  h.past.length
    ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future], last: null }
    : h;

export const redo = (h: History): History =>
  h.future.length
    ? { past: [...h.past, h.now], now: h.future[0]!, future: h.future.slice(1), last: null }
    : h;
