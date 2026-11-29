import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import {
  createPromo,
  listPromos,
  setPromoActive,
  type NewPromo,
  type PromoRow,
} from "@/v4/core/promo";
import { shopReady } from "@/v4/screens/actions";
import { v4DbOf } from "./v4-today.server";

/**
 * «Промокоды (v4)» (047): коды магазина с числом живых использований, новый код,
 * включить/выключить. Покупатель вводит код на карточке заказа до оплаты.
 * Схема v4 не открыта — «не подключена», а не сбой.
 */
export type V4PromosView =
  { state: "not_connected" } | { state: "no_shop" } | { state: "ready"; rows: PromoRow[] };

const SCHEMA_NOT_EXPOSED = /schema must be one of|PGRST106/i;

export async function loadV4Promos(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<V4PromosView> {
  let ready: boolean;
  try {
    ready = await shopReady(db, ctx.tenant.id);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return { state: "not_connected" };
    throw e;
  }
  if (!ready) return { state: "no_shop" };
  return { state: "ready", rows: await listPromos(db, ctx.tenant.id) };
}

export async function createV4Promo(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: Omit<NewPromo, "botId" | "currency" | "value"> & { value: number },
  db: V4Db = v4DbOf(ctx),
) {
  // Процент — как есть; фиксированная — из целых денег в минорные, валюта магазина.
  const value = input.kind === "percent" ? input.value : Math.round(input.value * 100);
  return createPromo(db, { ...input, botId: ctx.tenant.id, value, currency: null });
}

export async function toggleV4Promo(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { id: number; active: boolean },
  db: V4Db = v4DbOf(ctx),
) {
  return { ok: await setPromoActive(db, { botId: ctx.tenant.id, ...input }) };
}
