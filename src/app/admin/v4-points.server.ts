import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { v4DbOf } from "@/v4/core/db";
import { pointsSettings, setPointsRates, type PointsSettings } from "@/v4/core/points";

/**
 * «Баллы (v4)» (121, модуль loyalty): сколько процентов покупатель получает
 * баллами с оплаченного заказа и какую долю суммы товаров может оплатить ими в
 * чате. Магазина v4 нет — «нет магазина», а не сбой.
 */
export type V4PointsView = { state: "no_shop" } | ({ state: "ready" } & PointsSettings);

export async function loadV4Points(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<V4PointsView> {
  const s = await pointsSettings(db, ctx.tenant.id);
  return s ? { state: "ready", ...s } : { state: "no_shop" };
}

export async function saveV4Points(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { earnPct: number; redeemPct: number },
  db: V4Db = v4DbOf(ctx),
) {
  return setPointsRates(db, { botId: ctx.tenant.id, ...input });
}
