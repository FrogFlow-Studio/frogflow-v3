import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "./db";

/**
 * Приписка продавца к сообщению о выдаче (168), как v3 delivery_email_note:
 * его правило магазина («повторная отправка платная», «подписывайтесь на канал»)
 * последним абзацем. Как в v3, только в Instagram и WhatsApp.
 */
export const DELIVERY_NOTE_MAX = 1000;

/** Пусто — убрать приписку (null); длиннее предела — нельзя. */
export function cleanDeliveryNote(raw: string | null | undefined): string | null | false {
  const v = (raw ?? "").replace(/\r\n/g, "\n").trim();
  if (!v) return null;
  if (v.length > DELIVERY_NOTE_MAX) return false;
  return v;
}

export async function deliveryNote(db: V4Db, botId: string): Promise<string | null> {
  const r = (await db.call("delivery_note", { p_bot_id: botId }))[0]?.delivery_note;
  return typeof r === "string" && r ? r : null;
}

export async function setDeliveryNote(
  db: V4Db,
  input: { botId: string; note: string | null },
): Promise<boolean> {
  const clean = cleanDeliveryNote(input.note);
  if (clean === false) return false;
  const r = (await db.call("set_delivery_note", { p_bot_id: input.botId, p_note: clean }))[0]
    ?.set_delivery_note;
  if (typeof r !== "boolean") throw serverFailure("v4.set_delivery_note: пустой ответ");
  return r;
}

/** Сообщение о выдаче с припиской последним абзацем; в Telegram — без неё, как в v3. */
export function withDeliveryNote(text: string, channel: string, note: string | null): string {
  return note && channel !== "telegram" ? `${text}\n\n${note}` : text;
}
