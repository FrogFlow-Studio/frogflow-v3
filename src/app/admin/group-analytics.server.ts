import { analyticsWithBuyers, type PeriodTotals } from "@/core/analytics/analytics";
import { serverFailure } from "@/lib/server-failure";
import type { TenantContext } from "@/core/tenant/resolve.server";

/**
 * Общая аналитика магазинов одной группы (модуль «Несколько ботов», Яков 28.12):
 * продукты разные, а цифры одни — выручка, заказы, покупатели. Каждый магазин
 * читается под своим ключом арендатора, как при переключении; складывает сервер.
 * В браузер уходят только числа, без номеров покупателей.
 */

export type GroupShopRow = {
  id: string;
  name: string;
  currency: string;
  /** Магазин подписок по классам (settings.grade_subs). */
  gradeSubs: boolean;
  current: PeriodTotals;
  delta: { revenue: number | null; orders: number | null; buyers: number | null };
};

export type GroupSubs = {
  active: number;
  ending: number;
  ended: number;
  /** Купили подписку за период. */
  buyers: number;
  /** Из них есть и в другом боте группы (в его базе покупателей). */
  fromOtherBots: number;
};

export type GroupAnalytics = {
  days: number;
  shops: GroupShopRow[];
  /** Сумма по всем магазинам; null — валюты разные, складывать нельзя. */
  total: { currency: string; revenue: number; orders: number; avgCheck: number } | null;
  /** Разные люди, купившие хоть где-то за период. */
  buyers: number;
  /** Купили в двух магазинах и больше. */
  inSeveral: number;
  subs: GroupSubs | null;
};

const CHUNK = 200;

/** Сколько из этих Telegram-номеров есть среди покупателей бота (bot_users). */
async function knownIn(ctx: TenantContext, ids: readonly number[]): Promise<Set<number>> {
  const out = new Set<number>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const { data, error } = await ctx.db
      .from("bot_users")
      .select("telegram_id")
      .in("telegram_id", chunk)
      .order("user_key");
    if (error) throw serverFailure(`Покупатели бота для общей аналитики: ${error.message}`);
    for (const r of data ?? []) out.add(Number(r.telegram_id));
  }
  return out;
}

/** Сводка по магазинам группы; null — магазин один, сводить нечего. */
export async function groupAnalytics(
  ctxs: readonly TenantContext[],
  days: number,
  now = Date.now(),
): Promise<GroupAnalytics | null> {
  if (ctxs.length < 2) return null;
  const parts = await Promise.all(ctxs.map((ctx) => analyticsWithBuyers(ctx, days)));
  const shops: GroupShopRow[] = ctxs.map((ctx, i) => {
    const { a } = parts[i]!;
    return {
      id: ctx.tenant.id,
      name: ctx.tenant.name,
      currency: a.currency,
      gradeSubs: ctx.tenant.settings.grade_subs === true,
      current: a.current,
      delta: { revenue: a.delta.revenue, orders: a.delta.orders, buyers: a.delta.buyers },
    };
  });

  const seen = new Map<number, number>();
  for (const p of parts) for (const id of p.buyerIds) seen.set(id, (seen.get(id) ?? 0) + 1);
  const inSeveral = [...seen.values()].filter((n) => n > 1).length;

  const one = shops.every((s) => s.currency === shops[0]!.currency);
  const sum = (f: (t: PeriodTotals) => number) => shops.reduce((n, s) => n + f(s.current), 0);
  const revenue = sum((t) => t.revenue);
  const orders = sum((t) => t.orders);
  const total = one
    ? {
        currency: shops[0]!.currency,
        revenue,
        orders,
        avgCheck: orders ? Math.round(revenue / orders) : 0,
      }
    : null;

  // Подписки: цифры классов и кто пришёл в бот подписок из другого бота группы.
  let subs: GroupSubs | null = null;
  const subIdx = shops.findIndex((s) => s.gradeSubs);
  if (subIdx >= 0) {
    const { gradeSubsPage } = await import("./grade-subs.server");
    const page = await gradeSubsPage(ctxs[subIdx]!, now);
    const subBuyers = parts[subIdx]!.buyerIds;
    const known = new Set<number>();
    for (let i = 0; i < ctxs.length; i++) {
      if (i === subIdx) continue;
      for (const id of await knownIn(ctxs[i]!, subBuyers)) known.add(id);
    }
    subs = {
      active: page.stats.reduce((n, s) => n + s.active, 0),
      ending: page.stats.reduce((n, s) => n + s.ending, 0),
      ended: page.stats.reduce((n, s) => n + s.ended, 0),
      buyers: subBuyers.length,
      fromOtherBots: known.size,
    };
  }

  return { days, shops, total, buyers: seen.size, inSeveral, subs };
}
