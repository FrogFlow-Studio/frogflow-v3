import type { TenantContext } from "@/core/tenant/resolve.server";
import { COPY } from "@/channels/telegram/copy";
import { displayNo, getOrder } from "@/core/orders/orders";
import { orderBuyerLocale } from "@/core/orders/buyer-locale";
import { markKaspiInvoicePaid, type InvoicePaidResult } from "@/core/payments/kaspi-invoice";
import { api, notifyCustomer } from "./customer-notify.server";

/**
 * «Счёт Kaspi оплачен» — одна дорога для кнопки в админке и под уведомлением
 * в Telegram: внести оплату (core/payments/kaspi-invoice), сказать
 * покупателю в его канале, что деньги дошли, и заменить кнопки уведомления
 * на следующие шаги заказа. Покупателю пишем только когда оплату внесло это
 * нажатие: повтор ничего не вносит и второго сообщения не шлёт.
 */
export async function confirmKaspiInvoicePaid(
  ctx: TenantContext,
  orderId: number,
  actor: string,
): Promise<InvoicePaidResult & { no: number | null; currency: string | null }> {
  const r = await markKaspiInvoicePaid(ctx, orderId, actor);
  const order = await getOrder(ctx, orderId);
  const no = order ? displayNo(order) : null;
  if (!r.ok || !order) return { ...r, no, currency: order?.currency ?? null };
  const m = COPY[await orderBuyerLocale(ctx, order)];
  await notifyCustomer(ctx, order, m.kaspiInvoicePaid(displayNo(order))).catch((e) =>
    console.warn(`[kaspi-invoice:${ctx.tenant.id}] покупатель #${orderId} не уведомлён`, e),
  );
  if (ctx.tenant.telegramTokenEnc) {
    const { refreshOrderNotifyButtons } = await import("@/channels/telegram/order-notify");
    const { orderStepKeyboard } = await import("@/channels/telegram/order-notify-keys");
    const { sellerLocale } = await import("@/core/catalog/low-stock");
    await refreshOrderNotifyButtons(
      ctx,
      api(ctx),
      orderId,
      orderStepKeyboard({ ...order, status: "accepted" }, await sellerLocale(ctx)),
    );
  }
  return { ...r, no, currency: order.currency };
}
