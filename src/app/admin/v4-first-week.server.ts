import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { firstWeek, type FirstWeek } from "@/v4/seller/first-week";
import { v4DbOf } from "./v4-today.server";

/** Мастер «первые 7 дней» (071). Функции в базе ещё нет — карточки просто нет. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4FirstWeek(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<FirstWeek | null> {
  try {
    return await firstWeek(db, ctx.tenant.id);
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return null;
    throw e;
  }
}
