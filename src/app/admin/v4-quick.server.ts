import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import {
  addQuickReply,
  deleteQuickReply,
  listQuickReplies,
  type QuickReply,
} from "@/v4/seller/quick-replies";
import { v4DbOf } from "./v4-today.server";

/** Быстрые ответы панели v4. Функции в базе ещё нет — пустой список, не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4Quick(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<{ replies: QuickReply[]; connected: boolean }> {
  try {
    return { replies: await listQuickReplies(db, ctx.tenant.id), connected: true };
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return { replies: [], connected: false };
    throw e;
  }
}

export function addV4Quick(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { title: string; body: string; by: string },
  db: V4Db = v4DbOf(ctx),
) {
  return addQuickReply(db, { botId: ctx.tenant.id, ...input });
}

export async function deleteV4Quick(
  ctx: Pick<TenantContext, "db" | "tenant">,
  id: string,
  db: V4Db = v4DbOf(ctx),
) {
  return { ok: await deleteQuickReply(db, ctx.tenant.id, id) };
}
