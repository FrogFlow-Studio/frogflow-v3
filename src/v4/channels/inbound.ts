import { placeOrder, replyWindowOpen, touchBuyer } from "../core/platform";
import type { V4Db } from "../core/db";
import type { Order } from "../core/money/money";

/**
 * Входящие WhatsApp и витрины. Один и тот же заказ: touch_buyer и
 * place_order (Telegram — ходом магазина, shop-hook).
 *
 * Окно 24 часа — правило только для исходящих (разбор 7.2, 7.5): на входящее
 * покупателя ответить можно всегда, поэтому заказ, который он оформляет сам,
 * окном не отказывается. Исходящее без входящих суток не шлётся (marketingAllowed,
 * уведомления крона, пауза воронки, карточка из панели).
 */

export type BuyerChannel = "telegram" | "instagram" | "whatsapp" | "web";

export type InboundResult =
  | { type: "order"; buyerId: string; order: Order }
  | { type: "receipt"; buyerId: string; orderId: string }
  | { type: "text"; buyerId: string; text: string }
  | { type: "ignore" }
  | { type: "refused"; code: string };

/**
 * Покупка из канала. Покупатель создаётся один раз на внешний id.
 * Для учёта остатка вызывается place_order, не голый create_order.
 */
export async function checkout(
  db: V4Db,
  input: {
    botId: string;
    channel: BuyerChannel;
    externalId: string;
    country: string | null;
    productIds: string[];
    by: string;
    now?: Date;
  },
): Promise<InboundResult> {
  const buyerId = await touchBuyer(db, {
    botId: input.botId,
    channel: input.channel,
    externalId: input.externalId,
    country: input.country,
    ...(input.now ? { now: input.now } : {}),
  });
  const order = await placeOrder(db, {
    botId: input.botId,
    buyerId,
    country: input.country,
    productIds: input.productIds,
    by: input.by,
  });
  if (!order.ok) return { type: "refused", code: order.code };
  return { type: "order", buyerId, order: order.value };
}

/** Можно ли написать покупателю в Instagram или WhatsApp не в ответ на его сообщение. */
export function marketingAllowed(
  db: V4Db,
  input: { botId: string; channel: BuyerChannel; externalId: string; now?: Date },
): Promise<boolean> {
  return replyWindowOpen(db, input);
}
