import type { BotSpec } from "../spec";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Разделы, где правка идёт по одному ключу; остальные разделы заменяются целиком. */
const KEYED = ["steps", "tables"] as const;

/**
 * Правка описания: изменённые шаги и таблицы приходят целиком, null удаляет, о чём в правке
 * нет — остаётся байт в байт. Так просьба «поменяй цену» не может задеть остальной бот.
 * Результат ещё не проверен: его смотрит checkSpec. null — правка не того вида.
 */
export function applyPatch(spec: BotSpec, patch: unknown): Record<string, unknown> | null {
  if (!isObj(patch)) return null;
  const out: Record<string, unknown> = structuredClone(spec);
  for (const [key, value] of Object.entries(patch)) {
    if (key === "specVersion") continue;
    if (!(KEYED as readonly string[]).includes(key)) {
      if (value === null) delete out[key];
      else out[key] = value;
      continue;
    }
    if (!isObj(value)) return null;
    const part = { ...(out[key] as Record<string, unknown>) };
    for (const [id, v] of Object.entries(value)) {
      if (v === null) delete part[id];
      else part[id] = v;
    }
    out[key] = part;
  }
  return out;
}
