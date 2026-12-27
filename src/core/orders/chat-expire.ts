import { pageAll } from "@/core/db/page";
import { getSettingsStrict } from "@/core/settings/settings";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { rejectOrder } from "./reject-order";
import {
  CHAT_EXPIRE_KEY,
  CHAT_EXPIRE_SINCE_KEY,
  parseChatExpireHours,
} from "./chat-expire-settings";

export {
  CHAT_EXPIRE_HOURS,
  CHAT_EXPIRE_KEY,
  CHAT_EXPIRE_SINCE_KEY,
  chatExpireWrites,
  parseChatExpireHours,
} from "./chat-expire-settings";

const CHAT_PLATFORMS = ["telegram", "instagram", "whatsapp"] as const;

/**
 * Неоплаченный заказ из бота, Instagram или WhatsApp отменяется через
 * выбранное продавцом число часов: без чека и без внесённой оплаты он
 * закрывается общей отменой rejectOrder (статус cancelled, остаток на склад,
 * баллы и промокод — покупателю). Выключено по умолчанию: на 18.12.2026 у
 * одного клиента 315 таких заказов копились с 11.12, но решение о них — за
 * продавцом. Заказы, оформленные до включения (CHAT_EXPIRE_SINCE_KEY), не
 * трогаются никогда; без отметки включения — ничего не отменяем. Покупателю
 * сообщение не уходит, как и при отмене брошенного заказа с сайта.
 */
export async function expireChatOrders(
  ctx: TenantContext,
  now = new Date(),
): Promise<{ cancelled: number } | null> {
  const s = await getSettingsStrict(ctx, [CHAT_EXPIRE_KEY, CHAT_EXPIRE_SINCE_KEY]);
  const hours = parseChatExpireHours(s[CHAT_EXPIRE_KEY]);
  const since = Date.parse(s[CHAT_EXPIRE_SINCE_KEY] ?? "");
  if (hours === null || !Number.isFinite(since)) return null;
  const cutoff = new Date(now.getTime() - hours * 3600_000).toISOString();
  const rows = await pageAll(
    (from, to) =>
      ctx.db
        .from("orders")
        .select("id")
        .in("platform", [...CHAT_PLATFORMS])
        .eq("status", "awaiting_payment")
        .is("payment_proof_path", null)
        .eq("paid_amount", 0)
        .gte("created_at", new Date(since).toISOString())
        .lt("created_at", cutoff)
        .order("id")
        .range(from, to),
    "Чат: просрочка оплаты",
  );
  // Счёт Kaspi продавец выставляет и закрывает сам (core/payments/kaspi-invoice): по сроку не отменяем.
  const { kaspiInvoiceOrderIds } = await import("@/core/payments/kaspi-invoice");
  const invoiced = await kaspiInvoiceOrderIds(
    ctx,
    rows.map((o) => o.id),
  );
  let cancelled = 0;
  for (const o of rows) {
    if (invoiced.has(o.id)) continue;
    // Только из «ждёт оплаты» и только без внесённых денег: чек или оплата
    // в ту же минуту выигрывают, и отмена такой заказ не трогает.
    if (
      await rejectOrder(ctx, o.id, "cron", {
        from: ["awaiting_payment"],
        to: "cancelled",
        unpaidOnly: true,
      })
    )
      cancelled++;
  }
  return { cancelled };
}
