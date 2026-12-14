import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "./db";

/**
 * Ссылка «связаться с продавцом» (167), как v3 admin_contact_link: @ник, t.me,
 * сайт или телефон одной строкой. Покупатель видит её после «Позвать человека»,
 * если у магазина нет модуля «Поддержка».
 */
export const CONTACT_LINK_MAX = 200;

/** Пусто — убрать ссылку (null); строка с переносом или длиннее предела — нельзя. */
export function cleanContactLink(raw: string | null | undefined): string | null | false {
  const v = (raw ?? "").trim();
  if (!v) return null;
  if (v.length > CONTACT_LINK_MAX || /[\r\n]/.test(v)) return false;
  return v;
}

export async function contactLink(db: V4Db, botId: string): Promise<string | null> {
  const r = (await db.call("contact_link", { p_bot_id: botId }))[0]?.contact_link;
  return typeof r === "string" && r ? r : null;
}

export async function setContactLink(
  db: V4Db,
  input: { botId: string; link: string | null },
): Promise<boolean> {
  const clean = cleanContactLink(input.link);
  if (clean === false) return false;
  const r = (await db.call("set_contact_link", { p_bot_id: input.botId, p_link: clean }))[0]
    ?.set_contact_link;
  if (typeof r !== "boolean") throw serverFailure("v4.set_contact_link: пустой ответ");
  return r;
}
