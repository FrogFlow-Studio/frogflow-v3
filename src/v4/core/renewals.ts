import type { V4Db } from "./db";

/**
 * Товары-подписки (123, модуль subscriptions), как в v3 (core/catalog/subscription):
 * срок товара 7–365 дней; через срок после оплаченного заказа покупатель получает
 * одно напоминание «Продлить» / «Не напоминать». Автосписания нет. Ставит
 * напоминания крон (queue_renewals в tick), шлёт крон уведомлений.
 */

export const RENEW_MIN_DAYS = 7;
export const RENEW_MAX_DAYS = 365;

export function validRenewDays(days: number | null): boolean {
  return (
    days === null || (Number.isInteger(days) && days >= RENEW_MIN_DAYS && days <= RENEW_MAX_DAYS)
  );
}

export async function productRenewDays(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<number | null> {
  const v = (await db.call("product_renew_days", { p_bot_id: botId, p_product_id: productId }))[0]
    ?.product_renew_days;
  return v == null ? null : Number(v);
}

export async function setRenewDays(
  db: V4Db,
  input: { botId: string; productId: string; days: number | null },
): Promise<{ ok: true; days: number | null } | { ok: false; code: "bad_days" | "not_found" }> {
  if (!validRenewDays(input.days)) return { ok: false, code: "bad_days" };
  try {
    const v = (
      await db.call("set_renew_days", {
        p_bot_id: input.botId,
        p_product_id: input.productId,
        p_days: input.days,
      })
    )[0]?.set_renew_days;
    return { ok: true, days: v == null ? null : Number(v) };
  } catch (e) {
    if (e instanceof Error && e.message.includes("v4:product_not_found"))
      return { ok: false, code: "not_found" };
    throw e;
  }
}
