import { serverFailure } from "@/lib/server-failure";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Customer } from "@/core/customers/customers";
import { getSettingsStrict } from "@/core/settings/settings";
import { currencyForCountry, defaultCountryCode, convertForShop } from "@/core/pricing/pricing";
import type { Money } from "@/core/money/money";
import { amountDue, todayInTz, type PaymentMode } from "./pure";
import {
  closedRules,
  earliestOpenDate,
  isClosedDay,
  nextOpenDay,
  type ClosedRules,
} from "./closed-days";
import { recordStockChange, type StockChange, type StockMeta } from "@/core/catalog/stock-history";
import { changesCatalog } from "@/core/catalog/active-cache";

export type FulfillmentSettings = {
  pickup: boolean;
  delivery: boolean;
  paymentMode: PaymentMode;
  depositPercent: number;
};

export async function fulfillmentSettings(ctx: TenantContext): Promise<FulfillmentSettings> {
  const s = await getSettingsStrict(ctx, [
    "fulfillment_pickup_enabled",
    "fulfillment_delivery_enabled",
    "payment_mode",
    "deposit_percent",
  ]);
  const raw = Number(s.deposit_percent);
  return {
    pickup: s.fulfillment_pickup_enabled !== "false",
    delivery: s.fulfillment_delivery_enabled !== "false",
    paymentMode:
      s.payment_mode === "deposit" || s.payment_mode === "on_receipt" ? s.payment_mode : "full",
    depositPercent: Number.isFinite(raw) && raw >= 1 && raw <= 100 ? raw : 30,
  };
}

export async function amountDueNow(
  ctx: TenantContext,
  order: { total: number; fulfillment_kind: string },
): Promise<number> {
  if (order.fulfillment_kind !== "physical") return order.total;
  const s = await fulfillmentSettings(ctx);
  return amountDue(order.total, s.paymentMode, s.depositPercent);
}

export async function maxLeadTimeDaysInCart(
  ctx: TenantContext,
  customer: Customer,
): Promise<number> {
  const { data, error: dataError } = await ctx.db
    .from("cart_items")
    .select("products(lead_time_days)")
    .eq("telegram_id", customer.telegramId);
  if (dataError) throw serverFailure(`Выдача: ${dataError.message}`);
  let max = 0;
  for (const row of data ?? []) {
    const d = row.products?.lead_time_days;
    if (typeof d === "number" && d > max) max = d;
  }
  return max;
}

/** Самая ранняя дата выдачи: срок изготовления корзины и нерабочие дни магазина (одно правило для бота, Direct/WhatsApp и сайта). */
export async function earliestFulfillmentDate(
  ctx: TenantContext,
  customer: Customer,
  rules?: ClosedRules,
): Promise<string> {
  const days = await maxLeadTimeDaysInCart(ctx, customer);
  return earliestOpenDate(todayInTz(ctx.timezone), days, rules ?? (await closedRules(ctx)));
}

export type FulfillmentDateCheck =
  | { ok: true }
  | { ok: false; reason: "early"; minDate: string }
  | { ok: false; reason: "closed"; nextDate: string };

/** Проверка выбранной даты: не раньше `minDate` и не в нерабочий день; `nextDate` — ближайшая рабочая после неё. */
export function checkFulfillmentDate(
  iso: string,
  minDate: string,
  rules: ClosedRules,
): FulfillmentDateCheck {
  if (iso < minDate) return { ok: false, reason: "early", minDate };
  if (isClosedDay(iso, rules))
    return { ok: false, reason: "closed", nextDate: nextOpenDay(iso, rules) };
  return { ok: true };
}

export type DeliveryZone = { id: string; name: string; price: number };

export async function activeDeliveryZones(ctx: TenantContext): Promise<DeliveryZone[]> {
  const { data, error: dataError } = await ctx.db
    .from("delivery_zones")
    .select("id, name, price")
    .eq("is_active", true)
    .order("sort_order");
  if (dataError) throw serverFailure(`Выдача: ${dataError.message}`);
  return (data ?? []).map((z) => ({ id: z.id, name: z.name, price: Number(z.price) || 0 }));
}

/**
 * Комиссия зоны в валюте покупателя. Цена зоны задана в домашней валюте
 * продавца (валюта первой страны в реквизитах) и конвертируется тем же
 * курсом, что цены товаров; курс недоступен — остаёмся в домашней валюте.
 */
export async function zoneFee(
  ctx: TenantContext,
  zonePrice: number,
  countryCode: string | null | undefined,
): Promise<Money> {
  const home = (await currencyForCountry(ctx, await defaultCountryCode(ctx))) || "KZT";
  if (!ctx.tenant.modules.multi_currency)
    return { amount: Math.round(zonePrice) || 0, currency: home };
  const code = (countryCode || (await defaultCountryCode(ctx)) || "").toUpperCase();
  const currency = (code && (await currencyForCountry(ctx, code))) || home;
  if (currency === home) return { amount: Math.round(zonePrice) || 0, currency: home };
  const converted = await convertForShop(ctx, zonePrice, home, currency);
  return converted === null
    ? { amount: Math.round(zonePrice) || 0, currency: home }
    : { amount: converted, currency };
}

/**
 * Списание остатка CAS'ом; null — остаток не отслеживается. `sink` собирает
 * фактические изменения: событие истории остатка пишет вызывающий, когда
 * заказ уже создан (до тех пор откат не оставляет в истории пар «−1, +1»).
 */
async function decrementStockImpl(
  ctx: TenantContext,
  productId: string,
  qty: number,
  sink?: StockChange[],
): Promise<boolean> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: p, error: pError } = await ctx.db
      .from("products")
      .select("stock_quantity")
      .eq("id", productId)
      .maybeSingle();
    if (pError) throw serverFailure(`Выдача: ${pError.message}`);
    if (!p || p.stock_quantity === null) return true;
    if (p.stock_quantity < qty) return false;
    const { data, error: dataError } = await ctx.db
      .from("products")
      .update({ stock_quantity: p.stock_quantity - qty })
      .eq("id", productId)
      .eq("stock_quantity", p.stock_quantity)
      .select("id")
      .maybeSingle();
    if (dataError) throw serverFailure(`Выдача: ${dataError.message}`);
    if (data) {
      sink?.push({ productId, from: p.stock_quantity, to: p.stock_quantity - qty });
      return true;
    }
  }
  return false;
}

/** `log` — причина для истории остатка; без неё (откат оформления) событие не пишется. */
async function restoreStockImpl(
  ctx: TenantContext,
  productId: string,
  qty: number,
  log?: StockMeta,
): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: p, error: pError } = await ctx.db
      .from("products")
      .select("stock_quantity")
      .eq("id", productId)
      .maybeSingle();
    if (pError) throw serverFailure(`Выдача: ${pError.message}`);
    if (!p || p.stock_quantity === null) return;
    const { data, error: dataError } = await ctx.db
      .from("products")
      .update({ stock_quantity: p.stock_quantity + qty })
      .eq("id", productId)
      .eq("stock_quantity", p.stock_quantity)
      .select("id")
      .maybeSingle();
    if (dataError) throw serverFailure(`Выдача: ${dataError.message}`);
    if (data) {
      if (log)
        await recordStockChange(
          ctx,
          { productId, from: p.stock_quantity, to: p.stock_quantity + qty },
          log,
        );
      // Возврат выше порога снимает отметку «заканчивается»; сбой сюда не относится.
      await (
        await import("@/core/catalog/low-stock")
      )
        .resetLowStock(ctx, productId)
        .catch(() => {});
      return;
    }
  }
}

/**
 * Вернуть на склад всё, что списал заказ (placeOrder списывает при модуле
 * «Склад»). Для отклонённых и просроченных заказов с сайта: оформить их может
 * кто угодно, и без возврата пачка брошенных заказов обнулила бы остатки.
 */
async function restoreOrderStockImpl(
  ctx: TenantContext,
  orderId: number,
  reason: "cancel" | "refund" = "cancel",
  actor = "system",
): Promise<number> {
  if (!ctx.tenant.modules.stock) return 0;
  const { data, error: dataError } = await ctx.db
    .from("order_items")
    .select("product_id, quantity")
    .eq("order_id", orderId);
  if (dataError) throw serverFailure(`Выдача: ${dataError.message}`);
  // Позиции предзаказа остаток не списывали — и не возвращают (core/preorder).
  const { preorderLinesOfOrder } = await import("@/core/preorder/preorder");
  const pre = new Map<string, number>();
  for (const l of await preorderLinesOfOrder(ctx, orderId))
    pre.set(l.product_id, (pre.get(l.product_id) ?? 0) + l.quantity);
  let n = 0;
  // Наборы: составляющие возвращаются по событиям списания заказа (core/bundles/stock).
  const { restoreOrderBundles } = await import("@/core/bundles/stock");
  const bundles = await restoreOrderBundles(ctx, orderId, reason, actor);
  n += bundles.n;
  for (const it of data ?? []) {
    if (!it.product_id || bundles.bundleIds.has(it.product_id)) continue;
    let qty = Number(it.quantity) || 0;
    const skip = Math.min(qty, pre.get(it.product_id) ?? 0);
    if (skip > 0) {
      qty -= skip;
      pre.set(it.product_id, (pre.get(it.product_id) ?? 0) - skip);
    }
    if (qty > 0) await restoreStock(ctx, it.product_id, qty, { reason, orderId, actor });
    n++;
  }
  return n;
}

/**
 * Дописать внесённую сумму к paid_amount CAS'ом по старому значению: два
 * одновременных «Внести оплату» не теряют друг друга. Сумма, с которой
 * внесённое превысит total, не пишется совсем (как в v1): обрезка молча
 * теряла бы разницу, а в журнале осталась бы полная сумма. Копейка
 * округления — не переплата, такой остаток доводится ровно до total.
 * false — заказа нет, переплата или CAS не сошёлся за пять попыток.
 */
export async function recordPayment(
  ctx: TenantContext,
  orderId: number,
  amount: number,
): Promise<boolean> {
  if (!Number.isFinite(amount) || amount <= 0) return false;
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: order, error: orderError } = await ctx.db
      .from("orders")
      .select("paid_amount, total")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) throw serverFailure(`Выдача: ${orderError.message}`);
    if (!order) return false;
    const current = Number(order.paid_amount) || 0;
    const total = Number(order.total);
    const sum = Math.round((current + amount) * 100) / 100;
    if (sum > total + 0.01) return false;
    const next = Math.min(total, sum);
    const { data: updated, error: updatedError } = await ctx.db
      .from("orders")
      .update({ paid_amount: next })
      .eq("id", orderId)
      .eq("paid_amount", current)
      .select("id")
      .maybeSingle();
    if (updatedError) throw serverFailure(`Выдача: ${updatedError.message}`);
    if (updated) return true;
  }
  return false;
}

/** decrementStock со сбросом кеша активного каталога (core/catalog/active-cache). */
export const decrementStock = changesCatalog(decrementStockImpl);

/** restoreStock со сбросом кеша активного каталога (core/catalog/active-cache). */
export const restoreStock = changesCatalog(restoreStockImpl);

/** restoreOrderStock со сбросом кеша активного каталога (core/catalog/active-cache). */
export const restoreOrderStock = changesCatalog(restoreOrderStockImpl);
