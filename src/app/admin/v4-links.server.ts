import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { productLinks, setProductLinks, type RelatedProduct } from "@/v4/seller/product-links";
import { v4DbOf } from "./v4-today.server";

/** «С этим берут» (064). Функции в базе ещё нет — «не подключено», не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4ProductLinks(
  ctx: Pick<TenantContext, "db" | "tenant">,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ related: RelatedProduct[]; connected: boolean }> {
  try {
    return { related: await productLinks(db, ctx.tenant.id, productId), connected: true };
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return { related: [], connected: false };
    throw e;
  }
}

export function saveV4ProductLinks(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { productId: string; related: string[]; by: string },
  db: V4Db = v4DbOf(ctx),
) {
  return setProductLinks(db, { botId: ctx.tenant.id, ...input });
}
