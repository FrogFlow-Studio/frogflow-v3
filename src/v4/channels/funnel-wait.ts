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
  /** Шаг воронки, с которого продолжать (15.1). Старые задания несут productId. */
  index?: number;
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

export type WaitOptions = {
  /** Сколько пауз взять за проход (аренда 2 минуты). */
  limit?: number;
  /** Общий бюджет прохода; невзятые в работу паузы возвращаются в очередь. */
  budgetMs?: number;
  /** Часы для бюджета (тесты). */
  clock?: () => number;
};

/**
 * Подошедшие паузы. Берём пачку под аренду (054), шлём по одной и после каждой
 * ставим «готово». Кончился бюджет — остальные возвращаем в очередь, не отправляя.
 * Упал проход посреди отправки — аренда истечёт, и пауза станет «failed»:
 * карточка могла уйти, повторять не будем.
 */
export async function runDueWaits(
  db: V4Db,
  botIds: readonly string[],
  now: Date,
  post: WaitPost,
  opts: WaitOptions = {},
): Promise<WaitReport> {
  const report: WaitReport = { sent: 0, unknown: 0, failed: 0, window: 0 };
  if (botIds.length === 0) return report;
  const clock = opts.clock ?? Date.now;
  const deadline = clock() + (opts.budgetMs ?? 60_000);
  const rows = await db.call("claim_funnel_waits", {
    p_bot_ids: [...botIds],
    p_now: now.toISOString(),
    p_limit: opts.limit ?? 20,
  });
  for (const [i, row] of rows.entries()) {
    if (clock() >= deadline) {
      for (const rest of rows.slice(i)) {
        await db.call("release_funnel_wait", { p_id: Number(rest.id) });
      }
      break;
    }
    await oneWait(db, row, now, post, report);
    await db.call("finish_funnel_wait", { p_id: Number(row.id), p_now: now.toISOString() });
  }
  return report;
}

async function oneWait(
  db: V4Db,
  row: Record<string, unknown>,
  now: Date,
  post: WaitPost,
  report: WaitReport,
): Promise<void> {
  const payload = (row.payload ?? {}) as WaitPayload;
  const channel = payload.channel;
  if (channel !== "telegram" && channel !== "instagram" && channel !== "whatsapp") return;
  const index = typeof payload.index === "number" && payload.index >= 0 ? payload.index : null;
  if (!payload.funnelId || !payload.chatId || !payload.eventId) return;
  if (!payload.productId && index == null) return;
  const botId = String(row.bot_id);
  const resumed = await resumeWait(db, {
    botId,
    channel,
    chatId: payload.chatId,
    lang: payload.lang ?? "ru",
    ...(payload.productId ? { productId: payload.productId } : {}),
    ...(index != null ? { index } : {}),
    funnelId: payload.funnelId,
    eventId: payload.eventId,
    now,
  });
  if (resumed.kind === "window") report.window += 1;
  if (resumed.kind !== "card") return;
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
