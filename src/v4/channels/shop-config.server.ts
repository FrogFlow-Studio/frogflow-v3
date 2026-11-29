import type { TenantContext } from "@/core/tenant/resolve.server";
import { closedRules, nextOpenDay, type ClosedRules } from "@/core/fulfillment/closed-days";
import { activeDeliveryZones, fulfillmentSettings } from "@/core/fulfillment/fulfillment";
import { addDaysToIso, todayInTz } from "@/core/fulfillment/pure";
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
 */
export async function handoverFacts(ctx: TenantContext, now = new Date()): Promise<HandoverFacts> {
  const [fs, zones, rules] = await Promise.all([
    fulfillmentSettings(ctx),
    activeDeliveryZones(ctx),
    closedRules(ctx),
  ]);
  const today = todayInTz(ctx.timezone, now);
  return {
    pickup: fs.pickup,
    delivery: fs.delivery,
    zones: zones.map((z) => ({ id: z.id, name: z.name })),
    dates: openDates(today, rules),
    today,
  };
}
