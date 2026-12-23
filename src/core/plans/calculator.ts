import { planModules } from "./plans";
import {
  ADDONS,
  ADDON_MONTHLY_PRICE,
  ANNUAL_BILLED_MONTHS,
  CHANNEL_ADDONS,
  CONNECTION_PRICE,
  connectionFree,
  MONTHLY_PRICE,
  PLAN_TIERS,
  type PlanNiche,
  type PlanTier,
} from "./registry";

/**
 * Калькулятор тарифа для лендинга: только расчёт по реестру, без записи.
 * Telegram входит в любой тариф; WhatsApp и Instagram входят в тариф, если
 * его план ниши включает модуль канала, иначе доплата `ADDON_MONTHLY_PRICE`
 * за канал. Годовая оплата — `ANNUAL_BILLED_MONTHS` месяцев из 12 на всю
 * месячную сумму (тариф и каналы). Подключение — разово, при годовой оплате
 * (как и при любой от 3 месяцев) бесплатно. Рекомендуется самый дешёвый по месячной сумме тариф; при равенстве
 * — младший.
 */
export type ChannelAddon = (typeof CHANNEL_ADDONS)[number];
export type CalcChannel = "telegram" | ChannelAddon;
/** Порядок на странице. */
export const CALC_CHANNELS: readonly CalcChannel[] = ["telegram", "instagram", "whatsapp"];

export type TierQuote = {
  tier: PlanTier;
  /** Выбранные каналы, которые входят в тариф. */
  included: ChannelAddon[];
  /** Выбранные каналы с доплатой. */
  extra: ChannelAddon[];
  /** ₸ в месяц при помесячной оплате. */
  monthly: number;
  /** ₸ в месяц с учётом выбранной оплаты (при годовой — годовая сумма / 12). */
  perMonth: number;
  /** ₸ за год при годовой оплате. */
  yearTotal: number;
  /** Сколько экономит годовая оплата, ₸. */
  yearSaving: number;
  /** Подключение, ₸ разово. */
  connection: number;
};

export type CalcResult = { quotes: TierQuote[]; recommended: PlanTier };

export function quoteTier(
  niche: PlanNiche,
  tier: PlanTier,
  channels: readonly CalcChannel[],
  annual: boolean,
): TierQuote {
  const picked = CHANNEL_ADDONS.filter((k) => channels.includes(k));
  // В Pro один канал на выбор: выбран только WhatsApp — он и входит, выбраны оба — второй с доплатой.
  const proChannel = picked.length === 1 ? picked[0] : undefined;
  const modules = planModules(niche, tier, undefined, undefined, proChannel);
  const included = picked.filter((k) => modules.has(ADDONS[k].modules[0]));
  const extra = picked.filter((k) => !included.includes(k));
  const monthly = MONTHLY_PRICE[tier] + extra.reduce((s, k) => s + ADDON_MONTHLY_PRICE[k], 0);
  const yearTotal = monthly * ANNUAL_BILLED_MONTHS;
  return {
    tier,
    included,
    extra,
    monthly,
    perMonth: annual ? Math.round(yearTotal / 12) : monthly,
    yearTotal,
    yearSaving: monthly * 12 - yearTotal,
    // Годовая оплата — от 3 месяцев, подключение бесплатно (connectionFree).
    connection: connectionFree(annual ? "year" : "month") ? 0 : CONNECTION_PRICE[tier],
  };
}

export function calculate(
  niche: PlanNiche,
  channels: readonly CalcChannel[],
  annual: boolean,
): CalcResult {
  const quotes = PLAN_TIERS.map((t) => quoteTier(niche, t, channels, annual));
  const cheapest = quotes.reduce((best, q) => (q.monthly < best.monthly ? q : best));
  return { quotes, recommended: cheapest.tier };
}
