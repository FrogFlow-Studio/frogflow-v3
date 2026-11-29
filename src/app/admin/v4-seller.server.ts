import { storefrontBase } from "@/core/tenant/custom-domain";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import type { SellerProfile } from "@/v4/seller/prompt";
import { type Readiness, sellerReadiness } from "@/v4/seller/readiness";
import { saveSellerSettings, sellerSettings, type SellerSettings } from "@/v4/seller/settings";
import { v4DbOf } from "./v4-today.server";

/** Связка панели с настройками ИИ-продавца в v4 (как «Сегодня (v4)», v4-today.server). */

export type V4SellerView =
  | { state: "not_connected" }
  | { state: "no_shop" }
  | {
      state: "ready";
      settings: SellerSettings;
      readiness: Readiness | null;
      /** Полный адрес магазина (свой домен или общий): продавец копирует его в шапку профиля. */
      shopUrl?: string;
    };

const SCHEMA_NOT_EXPOSED = /schema must be one of|PGRST106/i;

export async function loadV4Seller(
  ctx: Pick<TenantContext, "db" | "tenant"> & { appUrl?: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4SellerView> {
  let s: SellerSettings | null;
  try {
    s = await sellerSettings(db, ctx.tenant.id);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return { state: "not_connected" };
    throw e;
  }
  if (!s) return { state: "no_shop" };
  const readiness = await sellerReadiness(db, ctx.tenant.id);
  return ctx.tenant.settings?.slug && ctx.appUrl
    ? { state: "ready", settings: s, readiness, shopUrl: storefrontBase(ctx.tenant, ctx.appUrl) }
    : { state: "ready", settings: s, readiness };
}

export function saveV4Seller(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { profile: SellerProfile; spamWords: string[]; version: string },
  db: V4Db = v4DbOf(ctx),
) {
  return saveSellerSettings(db, { botId: ctx.tenant.id, ...input });
}
