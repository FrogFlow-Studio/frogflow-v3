import { createHash } from "node:crypto";
import { serviceDb } from "@/core/db/client.server";
import { serverFailure } from "@/lib/server-failure";

/**
 * Журнал и откат действий помощника за 7 дней (решение Якова 29.11).
 * Каждая успешная запись помощника — строка журнала; если перед записью
 * удалось снять «как было» (recipes.ts, generic-undo.ts), в строке лежит
 * вызов, который вернёт прежнее. Строка `operator_settings`:
 * `assistant_undo:<чей>:<срок ISO>:<nonce>` — список своего человека читается
 * по префиксу, просроченное чистится по сроку в ключе. Откат забирает строку
 * удалением с возвратом: двойное нажатие откатывает один раз.
 */

export const UNDO_PREFIX = "assistant_undo:";
export const UNDO_TTL_MS = 7 * 24 * 3600_000;
const PAGE = 500;

export type UndoCall = { name: string; data: unknown };
/** Проверка перед откатом: состояние всё ещё то, что записал помощник (никто не менял после). */
export type UndoCheck = {
  read: string;
  data?: unknown;
  where: Where;
  want: Record<string, unknown>;
};
/** Где в ответе функции чтения лежит изменённое: свойство (пусто — весь ответ) и id в списке. */
export type Where = { path: string; id?: unknown };
export type UndoPoint = {
  who: string;
  scope: "admin" | "operator";
  /** Функция, которую вызвал помощник, — подпись в журнале строится по ней на языке панели. */
  name?: string;
  /** Что сделал помощник — для модели (list_undo) и запасная подпись. */
  label: string;
  /** Чем вернуть как было; null — действие только в журнале, отката нет. */
  call: UndoCall | null;
  /** Просьба, по которой сделано (начало текста). */
  ask?: string;
  check?: UndoCheck;
  at: string;
};

/** Строка журнала помощника: что, когда, по какой просьбе и можно ли отменить. */
export type JournalItem = {
  id: string;
  name: string;
  label: string;
  at: string;
  undoable: boolean;
  ask?: string;
};

const whoKey = (who: string) => createHash("sha256").update(who).digest("hex").slice(0, 16);
const prefixOf = (who: string) => `${UNDO_PREFIX}${whoKey(who)}:`;

export async function recordUndo(p: Omit<UndoPoint, "at">, now = Date.now()): Promise<string> {
  const db = serviceDb();
  const nonce = crypto.randomUUID();
  const prefix = prefixOf(p.who);
  const key = `${prefix}${new Date(now + UNDO_TTL_MS).toISOString()}:${nonce}`;
  const value: UndoPoint = { ...p, at: new Date(now).toISOString() };
  const { error } = await db
    .from("operator_settings")
    .insert({ key, value: JSON.stringify(value) });
  if (error) throw serverFailure(`assistant undo: ${error.message}`);
  const { error: e } = await db
    .from("operator_settings")
    .delete()
    .like("key", `${prefix}%`)
    .lt("key", `${prefix}${new Date(now).toISOString()}`);
  if (e) console.warn("[assistant] prune undo:", e.message);
  return key.slice(prefix.length);
}

/** Журнал помощника этого человека за 7 дней: свежие сверху. */
export async function listUndo(who: string, now = Date.now()): Promise<JournalItem[]> {
  const prefix = prefixOf(who);
  const out: JournalItem[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await serviceDb()
      .from("operator_settings")
      .select("key, value")
      .like("key", `${prefix}%`)
      .gte("key", `${prefix}${new Date(now).toISOString()}`)
      .order("key", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw serverFailure(`assistant undo: ${error.message}`);
    for (const r of data ?? []) {
      const p = JSON.parse(r.value ?? "{}") as UndoPoint;
      if (p.who !== who) continue;
      out.push({
        id: r.key.slice(prefix.length),
        name: p.name ?? p.call?.name ?? "",
        label: p.label,
        at: p.at,
        undoable: !!p.call,
        ...(p.ask ? { ask: p.ask } : {}),
      });
    }
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

export type UndoClaim =
  | { ok: true; point: UndoPoint & { call: UndoCall } }
  | { ok: false; reason: "gone" | "expired" | "foreign" | "no_undo" };

export async function claimUndo(id: string, who: string, now = Date.now()): Promise<UndoClaim> {
  if (!/^\d{4}-\d\d-\d\dT[\d:.]+Z:[0-9a-f-]{36}$/.test(id)) return { ok: false, reason: "gone" };
  const key = `${prefixOf(who)}${id}`;
  const db = serviceDb();
  const read = await db.from("operator_settings").select("value").eq("key", key).maybeSingle();
  if (read.error) throw serverFailure(`assistant undo: ${read.error.message}`);
  if (!read.data?.value) return { ok: false, reason: "gone" };
  const p = JSON.parse(read.data.value) as UndoPoint;
  if (p.who !== who) return { ok: false, reason: "foreign" };
  // Строка журнала без отката остаётся в журнале.
  if (!p.call) return { ok: false, reason: "no_undo" };
  const del = await db.from("operator_settings").delete().eq("key", key).select("key");
  if (del.error) throw serverFailure(`assistant undo: ${del.error.message}`);
  if (!del.data?.length) return { ok: false, reason: "gone" };
  if (Date.parse(id.slice(0, id.lastIndexOf(":"))) < now) return { ok: false, reason: "expired" };
  return { ok: true, point: { ...p, call: p.call } };
}
