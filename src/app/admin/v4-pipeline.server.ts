import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, type V4Db } from "@/v4/core/db";
import { pipelineBoard, type Board } from "@/v4/core/pipeline";
import { shopReady } from "@/v4/screens/actions";

/** «Воронка (v4)» (131, модуль crm_pipeline): доска заказов и заявок по этапам. */
export type V4PipelineView = { state: "no_shop" } | ({ state: "ready" } & Board);

export async function loadV4Pipeline(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<V4PipelineView> {
  if (!(await shopReady(db, ctx.tenant.id))) return { state: "no_shop" };
  return { state: "ready", ...(await pipelineBoard(db, ctx.tenant.id)) };
}
