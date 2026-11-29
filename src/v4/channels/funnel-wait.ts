/**
 * Пауза воронки. Задание ставит пуск, забирает крон v4 и отправляет карточку
 * покупателю тем же отправителем, что и уведомления. Второй прогон ту же
 * карточку не шлёт. Пустой список магазинов в базу не ходит. «Отправлено» —
 * только когда канал принял сообщение (или мог принять: обрыв не повторяем).
 */

import type { SendOutcome } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import type { CardChannel } from "./card";
import { resumeWait, type WaitAddress } from "./funnel-start";
import type { CardPost } from "./shop-hook";

type WaitPayload = {
  funnelId?: string;
  chatId?: string;
  channel?: string;
  lang?: string;
  productId?: string;
  eventId?: string;
};

/** Отправить карточку паузы покупателю. Нет отправителя у магазина — «failed». */
export type WaitPost = (input: {
  botId: string;
  channel: CardChannel;
  chatId: string;
  address: WaitAddress;
  card: CardPost;
}) => Promise<SendOutcome>;

export type WaitReport = {
  /** Канал принял карточку. */
  sent: number;
  /** Обрыв или 5xx: могло дойти, не повторяем. */
  unknown: number;
  /** Канал точно не принял или писать нечем. */
  failed: number;
  /** Instagram и WhatsApp за краем 24 часов: дело продавцу. */
  window: number;
};

/** Подошедшие паузы. Отметка до отправки; шлёт только выигравший отметку. */
export async function runDueWaits(
  db: V4Db,
  botIds: readonly string[],
  now: Date,
  post: WaitPost,
): Promise<WaitReport> {
  const report: WaitReport = { sent: 0, unknown: 0, failed: 0, window: 0 };
  if (botIds.length === 0) return report;
  const rows = await db.call("claim_funnel_waits", {
    p_bot_ids: [...botIds],
    p_now: now.toISOString(),
  });
  for (const row of rows) {
    const payload = (row.payload ?? {}) as WaitPayload;
    const channel = payload.channel;
    if (channel !== "telegram" && channel !== "instagram" && channel !== "whatsapp") continue;
    if (!payload.funnelId || !payload.chatId || !payload.productId || !payload.eventId) continue;
    const botId = String(row.bot_id);
    const resumed = await resumeWait(db, {
      botId,
      channel,
      chatId: payload.chatId,
      lang: payload.lang ?? "ru",
      productId: payload.productId,
      funnelId: payload.funnelId,
      eventId: payload.eventId,
      now,
    });
    if (resumed.kind === "window") report.window += 1;
    if (resumed.kind !== "card") continue;
    const card = resumed.delivery.card;
    const outcome = await post({
      botId,
      channel,
      chatId: payload.chatId,
      address: resumed.address,
      card: {
        chatId: payload.chatId,
        text: card.text,
        buttons: card.buttons,
        ...(card.photoUrl ? { photoUrl: card.photoUrl } : {}),
      },
    });
    report[outcome] += 1;
  }
  return report;
}
