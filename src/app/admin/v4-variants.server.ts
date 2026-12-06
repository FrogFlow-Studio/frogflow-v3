import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, v4NotReady, type V4Db, type V4Result } from "@/v4/core/db";
import { listVariants, saveVariant, setVariantActive, type Variant } from "@/v4/seller/variants";

/** Варианты товара v4 из панели (096). Без миграции 096 — «не подключено». */
type Ctx = Pick<TenantContext, "db" | "tenant">;

export async function loadV4Variants(
  ctx: Ctx,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ variants: Variant[]; connected: boolean }> {
  try {
    return { variants: await listVariants(db, ctx.tenant.id, productId), connected: true };
  } catch (e) {
    if (v4NotReady(e)) return { variants: [], connected: false };
    throw e;
  }
}

export function saveV4Variant(
  ctx: Ctx,
  input: { productId: string; label: string; priceMinor: number; variantId?: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  return saveVariant(db, {
    botId: ctx.tenant.id,
    parentId: input.productId,
    label: input.label,
    priceMinor: input.priceMinor,
    ...(input.variantId ? { variantId: input.variantId } : {}),
  });
}

export function setV4VariantActive(
  ctx: Ctx,
  input: { variantId: string; active: boolean },
  db: V4Db = v4DbOf(ctx),
): Promise<boolean> {
  return setVariantActive(db, { botId: ctx.tenant.id, ...input });
}
