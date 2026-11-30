import { storefrontBase } from "@/core/tenant/custom-domain";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import type { SellerProfile } from "@/v4/seller/prompt";
import { parkedAgentModel, type AgentModel } from "@/v4/agent/model";
import { shopMarkupBp } from "@/v4/channels/adapt";
import {
  aiProfileCheck,
  shopProfileIssues,
  type AiCheckResult,
  type ProfileIssue,
} from "@/v4/seller/profile-check";
import { type Readiness, sellerReadiness } from "@/v4/seller/readiness";
import type { BuyerLang } from "@/v4/seller/texts";
import { saveSellerSettings, sellerSettings, type SellerSettings } from "@/v4/seller/settings";
import {
  readSellerQuiet,
  saveSellerQuiet,
  type QuietInput,
  type SellerQuiet,
} from "@/v4/seller/quiet";
import { v4DbOf } from "./v4-today.server";

/** Связка панели с настройками ИИ-продавца в v4 (как «Сегодня (v4)», v4-today.server). */

export type V4SellerView =
  | { state: "not_connected" }
  | { state: "no_shop" }
  | {
      state: "ready";
      settings: SellerSettings;
      readiness: Readiness | null;
      /** Проверка анкеты правилами (идея 24): нет условий возврата, сроки расходятся. */
      issues: ProfileIssue[];
      /** Тихие часы и отпуск (057); null — функции в базе ещё нет. */
      quiet: SellerQuiet | null;
      /** Полный адрес магазина (свой домен или общий): продавец копирует его в шапку профиля. */
      shopUrl?: string;
    };

const SCHEMA_NOT_EXPOSED = /schema must be one of|PGRST106/i;
const NO_FUNCTION = /PGRST202|Could not find the function/i;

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
  const issues = (await shopProfileIssues(db, ctx.tenant.id)) ?? [];
  const quiet = await readSellerQuiet(db, ctx.tenant.id).catch((e: unknown) => {
    if (e instanceof Error && NO_FUNCTION.test(e.message)) return null;
    throw e;
  });
  return ctx.tenant.settings?.slug && ctx.appUrl
    ? {
        state: "ready",
        settings: s,
        readiness,
        issues,
        quiet,
        shopUrl: storefrontBase(ctx.tenant, ctx.appUrl),
      }
    : { state: "ready", settings: s, readiness, issues, quiet };
}

export function saveV4Seller(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { profile: SellerProfile; spamWords: string[]; version: string },
  db: V4Db = v4DbOf(ctx),
) {
  return saveSellerSettings(db, { botId: ctx.tenant.id, ...input });
}

/** Тихие часы и отпуск продавца (057). */
export function saveV4Quiet(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: QuietInput,
  db: V4Db = v4DbOf(ctx),
) {
  return saveSellerQuiet(db, ctx.tenant.id, input);
}

/**
 * ИИ-проверка анкеты с баланса ИИ магазина. Модель на стоянке, пока нет бюджета
 * (решение 29.11): ответ parked, страница пишет, что ИИ-проверка выключена.
 */
export async function aiCheckV4Profile(
  ctx: Pick<TenantContext, "db" | "tenant">,
  lang: BuyerLang,
  deps: { db?: V4Db; walletDb?: V4Db; model?: AgentModel } = {},
): Promise<AiCheckResult> {
  const model = deps.model ?? parkedAgentModel;
  if (model === parkedAgentModel) return { ok: false, code: "parked" };
  const db = deps.db ?? v4DbOf(ctx);
  const walletDb = deps.walletDb ?? (await serviceWalletDb());
  return aiProfileCheck({
    db,
    walletDb,
    model,
    markupBp: () => shopMarkupBp(db, ctx.tenant.id),
    botId: ctx.tenant.id,
    lang,
  });
}

async function serviceWalletDb(): Promise<V4Db> {
  const { serviceDb } = await import("@/core/db/client.server");
  const { postgrestV4Db } = await import("@/v4/core/db");
  return postgrestV4Db(serviceDb() as unknown as Parameters<typeof postgrestV4Db>[0]);
}
