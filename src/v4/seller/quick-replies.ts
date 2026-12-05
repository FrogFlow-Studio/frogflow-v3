import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";

/**
 * Быстрые ответы продавца (059): заготовки для ответа покупателю в «Разговорах».
 * До 50 на магазин; тот же заголовок и текст второй раз не добавляются.
 */
export type QuickReply = { id: string; title: string; body: string };
export const QUICK_TITLE_MAX = 60;
export const QUICK_BODY_MAX = 2000;

/**
 * Подставляет имя и номер заказа. Заготовка без скобок уходит как есть.
 * Чужие скобки не трогаем.
 */
export function fillQuickReply(
  body: string,
  vars: { name?: string | null; orderNo?: number | null },
): string {
  if (!body.includes("{name}") && !body.includes("{order}")) return body;
  const name = vars.name?.trim() ? vars.name.trim() : "—";
  const order = vars.orderNo != null ? String(vars.orderNo) : "—";
  return body.replaceAll("{name}", name).replaceAll("{order}", order);
}

export async function listQuickReplies(db: V4Db, botId: string): Promise<QuickReply[]> {
  const rows = await db.call("list_quick_replies", { p_bot_id: botId });
  return rows.map((r) => ({ id: String(r.id), title: String(r.title), body: String(r.body) }));
}

export async function addQuickReply(
  db: V4Db,
  input: { botId: string; title: string; body: string; by: string },
): Promise<{ ok: true; id: string } | { ok: false; code: "bad_input" | "full" }> {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || title.length > QUICK_TITLE_MAX || !body || body.length > QUICK_BODY_MAX)
    return { ok: false, code: "bad_input" };
  const r = (
    await db.call("add_quick_reply", {
      p_bot_id: input.botId,
      p_title: title,
      p_body: body,
      p_by: input.by,
    })
  )[0]?.add_quick_reply;
  if (typeof r !== "string") throw serverFailure("v4.add_quick_reply: пустой ответ");
  return r === "full" ? { ok: false, code: "full" } : { ok: true, id: r };
}

export async function deleteQuickReply(db: V4Db, botId: string, id: string): Promise<boolean> {
  const r = (await db.call("delete_quick_reply", { p_bot_id: botId, p_id: id }))[0]
    ?.delete_quick_reply;
  if (typeof r !== "boolean") throw serverFailure("v4.delete_quick_reply: пустой ответ");
  return r;
}
