import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { stockForecast, type StockForecast } from "@/v4/seller/stock-forecast";
import { v4DbOf } from "./v4-today.server";

/** Прогноз «кончается» (072). Функции в базе ещё нет — карточки просто нет. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4StockForecast(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<StockForecast | null> {
  try {
    return await stockForecast(db, ctx.tenant.id);
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return null;
    throw e;
  }
}
