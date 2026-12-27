import type { TenantContext } from "@/core/tenant/resolve.server";
import { getSettingStrict } from "@/core/settings/settings";
import { servedByV2 } from "@/core/tenant/directory";
import { inChunks } from "@/lib/in-chunks";
import { serverFailure } from "@/lib/server-failure";
import { maskPhone } from "@/lib/log-mask";
import {
  KASPI_INVOICE_KEY,
  kaspiInvoiceCurrency,
  parseKaspiInvoice,
  parseOrderInvoice,
  type KaspiInvoiceSettings,
  type OrderInvoice,
} from "./kaspi-invoice-pure";

export * from "./kaspi-invoice-pure";

/**
 * «Счёт на Kaspi выставляю сам» (kaspi-invoice-pure): настройка магазина и
 * данные для счёта по заказу.
 *
 * Данные заказа (номер Kaspi, БИН, название) лежат в app_settings под ключом
 * `kaspi_inv_order:<id заказа>` (схема не меняется, как у счёта ссылкой,
 * core/orders/invoice-link). В журнал заказа — только отметка с
 * замаскированным номером: журналы личных данных не хранят. По метке
 * уборка не отменяет такой заказ через сутки и бот не напоминает про
 * реквизиты: счёт выставляет и закрывает продавец.
 */
export const ORDER_INVOICE_PREFIX = "kaspi_inv_order:";
export const orderInvoiceKey = (orderId: number) => `${ORDER_INVOICE_PREFIX}${orderId}`;

/** Настройка магазина; сбой чтения — сбой: иначе бот молча показал бы реквизиты. */
export async function kaspiInvoiceSettings(ctx: TenantContext): Promise<KaspiInvoiceSettings> {
  return parseKaspiInvoice(await getSettingStrict(ctx, KASPI_INVOICE_KEY));
}

/**
 * Режим счёта действует для этого заказа: включён у магазина, магазин на
 * новой платформе и заказ в тенге (Kaspi другой валюты не примет). null —
 * обычная оплата.
 */
export async function kaspiInvoiceFor(
  ctx: TenantContext,
  currency: string | null | undefined,
): Promise<KaspiInvoiceSettings | null> {
  if (!ctx.tenant.settings || !servedByV2(ctx.tenant) || !kaspiInvoiceCurrency(currency))
    return null;
  const s = await kaspiInvoiceSettings(ctx);
  return s.on ? s : null;
}

/**
 * Записать данные для счёта (повтор переписывает: покупатель мог поправить
 * номер). Отметка в журнале заказа — без самих цифр.
 */
export async function saveOrderInvoice(
  ctx: TenantContext,
  orderId: number,
  inv: OrderInvoice,
  actor = "buyer",
): Promise<void> {
  const { error } = await ctx.db.from("app_settings").upsert(
    {
      bot_id: ctx.tenant.id,
      key: orderInvoiceKey(orderId),
      value: JSON.stringify(inv),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "bot_id,key" },
  );
  if (error) throw serverFailure(`Счёт Kaspi по заказу #${orderId}: ${error.message}`);
  const { recordOrderEvent } = await import("@/core/orders/events");
  await recordOrderEvent(
    ctx,
    orderId,
    "kaspi_invoice",
    { phone: maskPhone(inv.phone), legal: Boolean(inv.bin) },
    actor,
  );
}

export async function loadOrderInvoice(
  ctx: TenantContext,
  orderId: number,
): Promise<OrderInvoice | null> {
  const { data, error } = await ctx.db
    .from("app_settings")
    .select("value")
    .eq("key", orderInvoiceKey(orderId))
    .maybeSingle();
  if (error) throw serverFailure(`Счёт Kaspi по заказу #${orderId}: ${error.message}`);
  return parseOrderInvoice(data?.value);
}

/** Данные счёта по многим заказам (выгрузка). */
export async function loadOrderInvoices(
  ctx: TenantContext,
  orderIds: readonly number[],
): Promise<Map<number, OrderInvoice>> {
  const rows = await inChunks(
    orderIds.map(orderInvoiceKey),
    (chunk) => ctx.db.from("app_settings").select("key, value").in("key", chunk).order("key"),
    "Счета Kaspi",
  );
  const out = new Map<number, OrderInvoice>();
  for (const r of rows) {
    const inv = parseOrderInvoice(r.value);
    const id = Number(r.key.slice(ORDER_INVOICE_PREFIX.length));
    if (inv && Number.isInteger(id)) out.set(id, inv);
  }
  return out;
}

/** Какие из заказов оформлены на счёт Kaspi (их не отменяем по сроку и не напоминаем о реквизитах). */
export async function kaspiInvoiceOrderIds(
  ctx: TenantContext,
  orderIds: readonly number[],
): Promise<Set<number>> {
  if (orderIds.length === 0) return new Set();
  const rows = await inChunks(
    orderIds.map(orderInvoiceKey),
    (chunk) => ctx.db.from("app_settings").select("key").in("key", chunk).order("key"),
    "Счета Kaspi",
  );
  return new Set(rows.map((r) => Number(r.key.slice(ORDER_INVOICE_PREFIX.length))));
}

/** Строки товаров заказа для счёта: название, количество, цена, НТИН. */
export async function invoiceItems(
  ctx: TenantContext,
  items: ReadonlyArray<{
    product_id: string | null;
    name_snapshot: string;
    quantity: number;
    price_snapshot: number;
  }>,
): Promise<Array<{ name: string; qty: number; price: number; ntin: string | null }>> {
  const { loadNtins } = await import("@/core/catalog/ntin");
  const ntins = await loadNtins(
    ctx,
    items.map((i) => i.product_id),
  );
  return items.map((i) => ({
    name: i.name_snapshot,
    qty: Number(i.quantity),
    price: Number(i.price_snapshot),
    ntin: i.product_id ? (ntins.get(i.product_id) ?? null) : null,
  }));
}

export type InvoicePaidResult =
  { ok: true; recorded: number } | { ok: false; reason: "not_found" | "closed" | "paid" };

/**
 * «Счёт Kaspi оплачен»: продавец увидел оплату у себя в Kaspi. Физический
 * заказ — вносится сумма, положенная сейчас (задаток или всё) за вычетом уже
 * внесённого, и заказ уходит в работу (recordManualPayment, с событием
 * «оплата» в журнале). Повторное нажатие ничего не дописывает: остатка нет.
 * Цифровой заказ выдаётся обычной кнопкой «Подтвердить и выдать».
 */
export async function markKaspiInvoicePaid(
  ctx: TenantContext,
  orderId: number,
  actor = "admin",
): Promise<InvoicePaidResult> {
  const { data: order, error } = await ctx.db
    .from("orders")
    .select("status, total, paid_amount, fulfillment_kind")
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw serverFailure(`Заказ #${orderId} не прочитан: ${error.message}`);
  if (!order || order.fulfillment_kind !== "physical") return { ok: false, reason: "not_found" };
  if (["rejected", "cancelled", "refunded"].includes(order.status))
    return { ok: false, reason: "closed" };
  const { amountDueNow } = await import("@/core/fulfillment/fulfillment");
  const { remainingDueNow } = await import("@/core/fulfillment/pure");
  const due = remainingDueNow(
    await amountDueNow(ctx, { total: Number(order.total), fulfillment_kind: "physical" }),
    order.paid_amount,
  );
  if (due <= 0) return { ok: false, reason: "paid" };
  const { recordManualPayment } = await import("@/core/orders/physical-admin");
  await recordManualPayment(ctx, orderId, due, actor);
  return { ok: true, recorded: due };
}

/**
 * Всё, что продавцу нужно для счёта в Kaspi Pay, простыми строками (без
 * HTML): номер, БИН и название, сумма к оплате сейчас, позиции с НТИН,
 * доставка и скидка. null — заказ не на счёт Kaspi.
 */
export async function invoiceForSeller(
  ctx: TenantContext,
  order: {
    id: number;
    total: number | string;
    currency: string;
    fulfillment_kind: string;
    delivery_fee?: number | string | null;
    paid_amount?: number | string | null;
    order_items?: ReadonlyArray<{
      product_id: string | null;
      name_snapshot: string;
      quantity: number;
      price_snapshot: number;
    }> | null;
  },
): Promise<{ invoice: OrderInvoice; due: number; lines: string[] } | null> {
  const invoice = await loadOrderInvoice(ctx, order.id);
  if (!invoice) return null;
  const { amountDueNow } = await import("@/core/fulfillment/fulfillment");
  const { remainingDueNow } = await import("@/core/fulfillment/pure");
  const { formatMoney } = await import("@/core/money/money");
  const { formatKaspiPhone, invoiceItemLines } = await import("./kaspi-invoice-pure");
  const total = Number(order.total);
  const due = remainingDueNow(
    await amountDueNow(ctx, { total, fulfillment_kind: order.fulfillment_kind }),
    order.paid_amount,
  );
  const items = order.order_items ?? [];
  const lines = [
    `Счёт Kaspi на номер ${formatKaspiPhone(invoice.phone)}`,
    ...(invoice.bin || invoice.company
      ? [
          `Покупатель для счёт-фактуры: ${[invoice.bin ? `БИН/ИИН ${invoice.bin}` : null, invoice.company].filter(Boolean).join(", ")}`,
        ]
      : []),
    `Сумма счёта: ${formatMoney(due, order.currency)}${due < total ? ` (задаток, весь заказ ${formatMoney(total, order.currency)})` : ""}`,
    ...invoiceItemLines(await invoiceItems(ctx, items), order.currency, formatMoney),
  ];
  const fee = Number(order.delivery_fee) || 0;
  if (fee > 0) lines.push(`Доставка: ${formatMoney(fee, order.currency)}`);
  const gross = items.reduce((s, i) => s + Number(i.price_snapshot) * Number(i.quantity), 0) + fee;
  const discount = Math.round((gross - total) * 100) / 100;
  if (discount > 0) lines.push(`Скидка: −${formatMoney(discount, order.currency)}`);
  return { invoice, due, lines };
}

/**
 * Заказы, о которых бот не напоминает реквизитами: оформленные на счёт Kaspi,
 * а при включённом режиме — любые в тенге (покупатель мог не дойти до номера,
 * и реквизиты ему всё равно не нужны). Сбой чтения настройки — не напоминаем.
 */
export async function noRequisitesReminder(
  ctx: TenantContext,
  orders: ReadonlyArray<{ id: number; currency: string }>,
): Promise<Set<number>> {
  if (orders.length === 0) return new Set();
  const on = await kaspiInvoiceSettings(ctx)
    .then((s) => s.on)
    .catch(() => true);
  const out = await kaspiInvoiceOrderIds(
    ctx,
    orders.map((o) => o.id),
  );
  if (on) for (const o of orders) if (kaspiInvoiceCurrency(o.currency)) out.add(o.id);
  return out;
}

/** id строки-заглушки: её нет в базе, админка её не видит (core/settings/payment-methods). */
export const KASPI_INVOICE_METHOD_ID = "kaspi-invoice-kz";

/**
 * Страна оплаты «Казахстан, тенге» для режима счёта, когда у магазина нет
 * своей строки Казахстана: реквизиты такому продавцу не нужны, и без этой
 * строки бот отвечал «Продавец ещё не настроил способы оплаты» (тест Якова
 * 27.12, dubai_parfum). Реквизитов и QR у заглушки нет. null — режим выключен.
 */
export async function kaspiInvoiceMethod(ctx: TenantContext): Promise<{
  id: string;
  bot_id: string;
  country_code: string;
  country_name: string;
  currency: string;
  instructions: string;
  qr_code_path: string | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
} | null> {
  if (!(await kaspiInvoiceFor(ctx, "KZT"))) return null;
  return {
    id: KASPI_INVOICE_METHOD_ID,
    bot_id: ctx.tenant.id,
    country_code: "KZ",
    country_name: "🇰🇿 Казахстан",
    currency: "KZT",
    instructions: "",
    qr_code_path: null,
    is_active: true,
    sort_order: 0,
    created_at: "1970-01-01T00:00:00Z",
  };
}
