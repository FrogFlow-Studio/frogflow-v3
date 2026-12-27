import { pageAll } from "@/core/db/page";
import { inChunks } from "@/lib/in-chunks";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { rejectOrder } from "@/core/orders/orders";
import { invoiceLinkOrderIds } from "@/core/orders/invoice-link";

/**
 * Неоплаченный заказ с сайта живёт сутки: без чека и оплаты он отменяется
 * общей отменой rejectOrder (статус cancelled), а списанный остаток
 * возвращается на склад. Оформить заказ на сайте может кто угодно, поэтому
 * брошенные заказы не должны держать товар. Ночная
 * уборка v1 (nightly_orders_maintenance) удаляет такие заказы только через
 * неделю и остаток не возвращает.
 */
export const WEB_ORDER_TTL_MS = 24 * 3600_000;

export async function expireWebOrders(
  ctx: TenantContext,
  now = new Date(),
): Promise<{ cancelled: number }> {
  const cutoff = new Date(now.getTime() - WEB_ORDER_TTL_MS).toISOString();
  const data = await pageAll(
    (from, to) =>
      ctx.db
        .from("orders")
        .select("id")
        .eq("platform", "web")
        .eq("status", "awaiting_payment")
        .is("payment_proof_path", null)
        .lt("created_at", cutoff)
        .order("id")
        .range(from, to),
    "Витрина: просрочка",
  );
  // Счета ссылкой из Instagram/WhatsApp: те же сутки на оплату. Метки
  // старше трёх суток не смотрим — такие заказы уже отменены или оплачены.
  const linkIds = await invoiceLinkOrderIds(ctx, new Date(now.getTime() - 3 * WEB_ORDER_TTL_MS));
  const links = await inChunks(
    linkIds,
    (chunk) =>
      ctx.db
        .from("orders")
        .select("id")
        .in("id", chunk)
        .eq("status", "awaiting_payment")
        .is("payment_proof_path", null)
        .lt("created_at", cutoff),
    "Витрина: просрочка по ссылке",
  );
  // Счёт Kaspi продавец выставляет и закрывает сам (core/payments/kaspi-invoice): по сроку не отменяем.
  const candidates = [...data, ...links];
  const { kaspiInvoiceOrderIds } = await import("@/core/payments/kaspi-invoice");
  const invoiced = await kaspiInvoiceOrderIds(
    ctx,
    candidates.map((o) => o.id),
  );
  let cancelled = 0;
  for (const o of candidates) {
    if (invoiced.has(o.id)) continue;
    // Та же отмена, что у продавца (возврат остатка и баллов), но только из
    // «ждёт оплаты»: чек или оплата картой в ту же минуту выигрывают.
    if (
      await rejectOrder(ctx, o.id, "cron", {
        from: ["awaiting_payment"],
        to: "cancelled",
      })
    )
      cancelled++;
  }
  return { cancelled };
}
