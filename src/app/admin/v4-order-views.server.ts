import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import type { OrderFilter } from "@/v4/core/platform";
import {
  deleteOrderView,
  listOrderViews,
  remindUnpaid,
  saveOrderView,
  type OrderView,
} from "@/v4/seller/order-views";
import { v4DbOf } from "./v4-today.server";

/** Виды «Заказов (v4)» (060). Функции в базе ещё нет — пустой список, не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4OrderViews(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<{ views: OrderView[]; connected: boolean }> {
  try {
    return { views: await listOrderViews(db, ctx.tenant.id), connected: true };
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return { views: [], connected: false };
    throw e;
  }
}

export function saveV4OrderView(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { name: string; filter: OrderFilter; olderHours: number | null; by: string },
  db: V4Db = v4DbOf(ctx),
) {
  return saveOrderView(db, { botId: ctx.tenant.id, ...input });
}

export async function deleteV4OrderView(
  ctx: Pick<TenantContext, "db" | "tenant">,
  id: string,
  db: V4Db = v4DbOf(ctx),
) {
  return { ok: await deleteOrderView(db, ctx.tenant.id, id) };
}

export function remindV4Unpaid(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { olderHours: number; by: string },
  db: V4Db = v4DbOf(ctx),
) {
  return remindUnpaid(db, { botId: ctx.tenant.id, ...input });
}
