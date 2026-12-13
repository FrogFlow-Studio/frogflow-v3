import type { TenantContext } from "@/core/tenant/resolve.server";
import { closedRules, nextOpenDay, type ClosedRules } from "@/core/fulfillment/closed-days";
import { activeDeliveryZones, fulfillmentSettings } from "@/core/fulfillment/fulfillment";
import { addDaysToIso, todayInTz } from "@/core/fulfillment/pure";
import { currencyForCountry, defaultCountryCode } from "@/core/pricing/pricing";
import { loadFreeDeliveryRules } from "@/core/fulfillment/free-delivery";
import { getSettingStrict } from "@/core/settings/settings";
import { legalConsentNeeded } from "@/core/storefront/consent";
import { storefrontBase } from "@/core/tenant/custom-domain";
import type { CheckoutShop } from "./checkout-card";
import type { HandoverFacts } from "./shop-hook";

/** Сколько рабочих дат показывать на шаге даты. */
export const OPEN_DATES = 7;

/** Ближайшие рабочие даты начиная с сегодняшней: нерабочие дни магазина пропускаются. */
export function openDates(today: string, rules: ClosedRules, count = OPEN_DATES): string[] {
  const out: string[] = [];
  let day = nextOpenDay(today, rules);
  for (let i = 0; i < count; i++) {
    out.push(day);
    day = nextOpenDay(addDaysToIso(day, 1), rules);
  }
  return out;
}

/**
 * Выдача магазина из его настроек: виды получения, активные зоны доставки и
 * рабочие даты (нерабочие дни недели и даты из настроек не предлагаются).
 * Цена зоны задана в домашней валюте продавца (валюта первой страны в
 * реквизитах, как `zoneFee` в v3); в заказ её переводит `set_fulfillment` (119).
 */
export async function handoverFacts(ctx: TenantContext, now = new Date()): Promise<HandoverFacts> {
  const [fs, zones, rules, home, free, freeCurrency] = await Promise.all([
    fulfillmentSettings(ctx),
    activeDeliveryZones(ctx),
    closedRules(ctx),
    defaultCountryCode(ctx).then((c) => currencyForCountry(ctx, c)),
    loadFreeDeliveryRules(ctx),
    getSettingStrict(ctx, "shop_currency").then((c) => (c || "KZT").toUpperCase()),
  ]);
  const today = todayInTz(ctx.timezone, now);
  return {
    pickup: fs.pickup,
    delivery: fs.delivery,
    zones: zones.map((z) => ({ id: z.id, name: z.name, price: z.price })),
    zoneCurrency: home || "KZT",
    // Пороги бесплатной доставки v3 (141): в валюте магазина, как free-delivery v3.
    ...(free.general > 0 || Object.keys(free.zones).length
      ? { freeFrom: { currency: freeCurrency, general: free.general, zones: free.zones } }
      : {}),
    dates: openDates(today, rules),
    today,
    timezone: ctx.timezone,
  };
}

/**
 * Ссылки на опубликованные юр. документы для шага оплаты: модуль legal_docs,
 * непустой текст документа и адрес витрины (slug). Иначе — нет ссылок.
 * Сбой чтения настроек — строка согласия с обеими ссылками: покупатель не
 * оформит заказ без согласия из-за временного сбоя (оформление не падает).
 */
export async function legalLinks(ctx: TenantContext): Promise<CheckoutShop["legal"]> {
  if (!ctx.tenant.modules.legal_docs || !ctx.tenant.settings.slug) return undefined;
  const c = await legalConsentNeeded(ctx).catch(() => ({ offer: true, privacy: true }));
  if (!c.offer && !c.privacy) return undefined;
  const base = `${storefrontBase(ctx.tenant, ctx.appUrl)}/legal`;
  return {
    offer: c.offer ? `${base}/offer` : null,
    privacy: c.privacy ? `${base}/privacy` : null,
  };
}
