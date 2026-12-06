import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { dayCheck, type DayCheck } from "@/v4/seller/day-check";
import { profitByCurrency, showProfit, type CurrencyProfit } from "@/v4/seller/milestone";
import { v4DbOf } from "@/v4/core/db";

/** «Сверка дня (v4)» (061). Схема или функция не открыта — «не подключена», не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export type V4MoneyView =
  | { state: "not_connected" }
  | { state: "no_shop" }
  | { state: "ready"; check: DayCheck; profit: CurrencyProfit[] | null };

export async function loadV4Money(
  ctx: Pick<TenantContext, "db" | "tenant">,
  day: string | null,
  db: V4Db = v4DbOf(ctx),
  opts: { sells?: boolean } = {},
): Promise<V4MoneyView> {
  try {
    const check = await dayCheck(db, ctx.tenant.id, day);
    if (!check) return { state: "no_shop" };
    // Консультант без продаж прибыль не видит; без модуля profit — тоже.
    // Валюты между собой не складываются.
    const profit =
      showProfit(opts.sells !== false) && ctx.tenant.modules.profit === true
        ? await profitByCurrency(db, ctx.tenant.id)
        : null;
    return { state: "ready", check, profit };
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return { state: "not_connected" };
    throw e;
  }
}
