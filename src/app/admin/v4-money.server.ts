import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { dayCheck, type DayCheck } from "@/v4/seller/day-check";
import { v4DbOf } from "./v4-today.server";

/** «Сверка дня (v4)» (061). Схема или функция не открыта — «не подключена», не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export type V4MoneyView =
  { state: "not_connected" } | { state: "no_shop" } | { state: "ready"; check: DayCheck };

export async function loadV4Money(
  ctx: Pick<TenantContext, "db" | "tenant">,
  day: string | null,
  db: V4Db = v4DbOf(ctx),
): Promise<V4MoneyView> {
  try {
    const check = await dayCheck(db, ctx.tenant.id, day);
    return check ? { state: "ready", check } : { state: "no_shop" };
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return { state: "not_connected" };
    throw e;
  }
}
