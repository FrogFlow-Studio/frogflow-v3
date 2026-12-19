import type { CatalogEntry } from "./catalog-types";
import type { Read } from "./recipes";
import type { UndoCall, UndoCheck, Where } from "./undo.server";

/**
 * Общий откат (план развития, У1): вместо рецепта на каждую функцию —
 * снимок «как было» той же функцией чтения, что показывает этот раздел
 * панели (saveXFn ← xFn / xsFn / xSettingsFn).
 *
 * Откат сам себя проверяет, поэтому не может затереть чужое:
 * 1. до записи в ответе чтения находим объект, где есть все поля запроса;
 * 2. после записи читаем снова и сверяем: эти поля стали ровно такими, как
 *    в запросе. Не сошлось (поле называется иначе, функция что-то
 *    пересчитала) — отката нет, помощник так и скажет;
 * 3. перед самим откатом читаем ещё раз: если с тех пор поля поменял
 *    кто-то другой, откат не делаем («changed»).
 */

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

const PREFIX = /^(save|set|update)([A-Z]\w*?)Fn$/;

/** Функция чтения для записи: тот же раздел, без входа или по id. */
export function readerFor(
  name: string,
  data: Record<string, unknown>,
  catalog: CatalogEntry[],
): { reader: CatalogEntry; input: unknown } | null {
  const m = PREFIX.exec(name);
  if (!m) return null;
  const base = m[2]![0]!.toLowerCase() + m[2]!.slice(1);
  for (const n of [`${base}Fn`, `${base}sFn`, `${base}SettingsFn`]) {
    const reader = catalog.find((e) => e.name === n && e.method === "GET");
    if (!reader) continue;
    if (!reader.input.trim()) return { reader, input: undefined };
    if (data.id !== undefined && /\bid\b/.test(reader.input))
      return { reader, input: { id: data.id } };
    return null;
  }
  return null;
}

/** Объект по адресу в ответе чтения. */
export function at(result: unknown, where: Where): Record<string, unknown> | null {
  let v: unknown = where.path ? (isObj(result) ? result[where.path] : undefined) : result;
  if (where.id !== undefined) {
    if (!Array.isArray(v)) return null;
    v = v.find((x) => isObj(x) && x.id === where.id);
  }
  return isObj(v) ? v : null;
}

/** Где в ответе лежит объект со всеми полями запроса: сам ответ, его свойство или элемент списка по id. */
export function locate(result: unknown, keys: string[], id: unknown): Where | null {
  const paths = ["", ...(isObj(result) ? Object.keys(result) : [])];
  for (const path of paths) {
    const v = path ? (result as Record<string, unknown>)[path] : result;
    const where: Where = Array.isArray(v) ? { path, id } : { path };
    if (Array.isArray(v) && id === undefined) continue;
    const o = at(result, where);
    if (o && keys.every((k) => k in o)) return where;
  }
  return null;
}

export function pick(o: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
}

/** Равны по смыслу: null и отсутствие — одно, число и его строка из numeric — одно. */
export function same(a: unknown, b: unknown): boolean {
  if ((a ?? null) === null || (b ?? null) === null) return (a ?? null) === (b ?? null);
  if (typeof a === "number" || typeof b === "number") {
    const x = Number(a);
    const y = Number(b);
    return Number.isFinite(x) && x === y && (typeof a !== "string" || a.trim() !== "");
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((x, i) => same(x, b[i]))
    );
  }
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((k) => same(a[k], b[k]));
  }
  return a === b;
}

export type GenericPrepared = (
  result: unknown,
) => Promise<{ call: UndoCall; check: UndoCheck } | null>;

/** Снять «как было» до записи; после успеха — проверенный вызов отката или null. */
export async function genericPrepare(
  entry: CatalogEntry,
  data: unknown,
  read: Read,
  catalog: CatalogEntry[],
): Promise<GenericPrepared | null> {
  if (entry.method !== "POST" || !isObj(data)) return null;
  const keys = Object.keys(data);
  if (!keys.length) return null;
  const r = readerFor(entry.name, data, catalog);
  if (!r) return null;
  const before = await read(r.reader.name, r.input);
  const where = locate(before, keys, data.id);
  if (!where) return null;
  const was = pick(at(before, where)!, keys);
  if (same(was, data)) return null; // ничего не меняется — отменять нечего
  // Было пусто, а функция пустого не принимает (в схеме нет nullable) — откат упал бы на проверке.
  const nullable = /nullable|nullish/.test(entry.input);
  if (!nullable && keys.some((k) => was[k] === null && data[k] !== null)) return null;
  return async () => {
    const after = at(await read(r.reader.name, r.input), where);
    if (!after || !same(pick(after, keys), data)) return null;
    return {
      call: { name: entry.name, data: was },
      check: {
        read: r.reader.name,
        ...(r.input !== undefined ? { data: r.input } : {}),
        where,
        want: pick(after, keys),
      },
    };
  };
}

/** Перед откатом: поля всё ещё такие, как их оставил помощник. */
export async function stillOurs(check: UndoCheck, read: Read): Promise<boolean> {
  const now = at(await read(check.read, check.data), check.where);
  return !!now && same(pick(now, Object.keys(check.want)), check.want);
}
