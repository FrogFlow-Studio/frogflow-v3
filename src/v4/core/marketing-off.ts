import type { V4Db } from "./db";

/**
 * Отписка покупателя от рекламы (149, перенос v3 core/customers/opt-out): акции,
 * возвратные продажи, похожие, день рождения, брошенная корзина, просьба оценить и
 * рассылки воронкой. Сообщения о заказе, оплате и выдаче приходят и отписанным.
 * Условная запись: true — флаг изменён этим вызовом, false — уже был таким.
 */
export async function setMarketingOff(
  db: V4Db,
  botId: string,
  buyerId: string,
  off: boolean,
): Promise<boolean> {
  const rows = await db.call("set_marketing_off", {
    p_bot_id: botId,
    p_buyer_id: buyerId,
    p_off: off,
  });
  return rows[0]?.set_marketing_off === true;
}

/** Рекламные виды уведомлений: под ними кнопка «Отписаться» (как v4.marketing_kind). */
export const MARKETING_KINDS: ReadonlySet<string> = new Set([
  "winback",
  "birthday",
  "similar",
  "offer_announce",
  "offer_remind",
  "cart_nudge",
  "review_ask",
]);
