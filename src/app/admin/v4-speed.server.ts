import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { replySpeed, type ReplySpeed } from "@/v4/seller/reply-speed";
import { v4DbOf } from "./v4-today.server";

/** Функции в базе ещё нет — null («не подключено»), не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4Speed(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<ReplySpeed | null> {
  try {
    return await replySpeed(db, ctx.tenant.id, 7);
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return null;
    throw e;
  }
}
