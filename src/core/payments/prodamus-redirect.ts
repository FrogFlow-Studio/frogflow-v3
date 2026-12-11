import { createHmac, timingSafeEqual } from "node:crypto";
import type { TenantContext } from "@/core/tenant/resolve.server";

/**
 * Ссылка на оплату Продамусом через наш адрес `/api/pay/<магазин>/<заказ>?t=…`.
 *
 * Instagram дописывает к ссылке из кнопки `&fbclid=…`, а форма Продамуса
 * проверяет подпись по всем параметрам адреса: лишний параметр — «Ошибка
 * подписи передаваемых данных. Оплата отменена», форма пустая (AATeach #4361,
 * #4395, 08.12: та же ссылка без fbclid открывалась с суммой). Наш адрес хвост
 * игнорирует и перенаправляет на чистую подписанную ссылку, собранную заново
 * по заказу (сумма, курс и подпись — те же, что в choosePayment).
 */

/** Подпись адреса: заказ угадывается, без неё чужую ссылку не открыть. */
export function payRedirectToken(secret: string, botId: string, orderId: number): string {
  return createHmac("sha256", secret)
    .update(`ff-pay-redirect\0${botId}\0${orderId}`)
    .digest("hex")
    .slice(0, 32);
}

export function verifyPayRedirect(
  secret: string,
  botId: string,
  orderId: number,
  token: string | null,
): boolean {
  if (!token || !/^[0-9a-f]{32}$/.test(token)) return false;
  return timingSafeEqual(Buffer.from(payRedirectToken(secret, botId, orderId)), Buffer.from(token));
}

/** Наш адрес для кнопки «Оплатить» в Instagram. */
export async function prodamusRedirectUrl(ctx: TenantContext, orderId: number): Promise<string> {
  const { env } = await import("@/config/env");
  const t = payRedirectToken(env().SESSION_SECRET, ctx.tenant.id, orderId);
  return `${ctx.appUrl}/api/pay/${ctx.tenant.id}/${orderId}?t=${t}`;
}

/**
 * Чистая ссылка Продамуса по заказу — как её собирает бот на шаге оплаты.
 * null — заказ уже не ждёт оплаты, Продамус выключен или не берёт валюту.
 */
export async function prodamusLinkForOrder(
  ctx: TenantContext,
  orderId: number,
): Promise<string | null> {
  const { getOrder, displayNo } = await import("@/core/orders/orders");
  const order = await getOrder(ctx, orderId);
  if (!order || order.status !== "awaiting_payment") return null;
  const { prodamusFor, prodamusOrderUrl } = await import("./payment");
  const cfg = await prodamusFor(ctx, order.currency, order.country_code ?? null);
  if (!cfg.ready) return null;
  const { amountDueNow } = await import("@/core/fulfillment/fulfillment");
  const due = await amountDueNow(ctx, {
    total: Number(order.total),
    fulfillment_kind: order.fulfillment_kind,
  });
  const { orderPageUrl } = await import("@/core/storefront/web-order");
  const link = await prodamusOrderUrl(ctx, cfg, {
    orderId: order.id,
    no: displayNo(order),
    due,
    currency: order.currency,
    back: (await orderPageUrl(ctx, order.id)) ?? ctx.appUrl,
    email: order.customer_email,
    items: (order.order_items ?? []).map((i) => i.name_snapshot),
  });
  return link?.url ?? null;
}
