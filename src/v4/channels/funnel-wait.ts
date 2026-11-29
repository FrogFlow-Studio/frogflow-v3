/**
 * Пауза воронки. Задание ставит пуск, забирает уже существующий крон v4.
 * Второй прогон ту же карточку не шлёт. Пустой список магазинов в базу не ходит.
 */

import type { V4Db } from "../core/db";
import { resumeWait } from "./funnel-start";

type WaitPayload = {
  funnelId?: string;
  chatId?: string;
  channel?: string;
  lang?: string;
  productId?: string;
  eventId?: string;
};

/** Подошедшие паузы. Карточка собирается до отметки. Пустой список магазинов — ноль, без чтения. */
export async function runDueWaits(
  db: V4Db,
  botIds: readonly string[],
  now = new Date(),
): Promise<{ sent: number }> {
  if (botIds.length === 0) return { sent: 0 };
  const rows = await db.call("claim_funnel_waits", {
    p_bot_ids: [...botIds],
    p_now: now.toISOString(),
  });
  let sent = 0;
  for (const row of rows) {
    const payload = (row.payload ?? {}) as WaitPayload;
    const channel = payload.channel;
    if (channel !== "telegram" && channel !== "instagram" && channel !== "whatsapp") continue;
    if (!payload.funnelId || !payload.chatId || !payload.productId || !payload.eventId) continue;
    const claimed = await resumeWait(db, {
      botId: String(row.bot_id),
      channel,
      chatId: payload.chatId,
      lang: payload.lang ?? "ru",
      productId: payload.productId,
      funnelId: payload.funnelId,
      eventId: payload.eventId,
    });
    if (claimed) sent += 1;
  }
  return { sent };
}
