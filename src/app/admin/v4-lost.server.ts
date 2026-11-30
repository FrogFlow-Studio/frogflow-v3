import type { TenantContext } from "@/core/tenant/resolve.server";
import { parkedAgentModel, type AgentModel } from "@/v4/agent/model";
import { shopMarkupBp } from "@/v4/channels/adapt";
import type { V4Db } from "@/v4/core/db";
import {
  aiLostReasons,
  lostReportLast,
  type LostReport,
  type LostResult,
} from "@/v4/seller/lost-sales";
import type { BuyerLang } from "@/v4/seller/texts";
import { v4DbOf } from "./v4-today.server";

/** «Почему не купили» (070). Функции в базе ещё нет — «не подключено», не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4LostReport(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<{ report: LostReport | null; connected: boolean }> {
  try {
    return { report: await lostReportLast(db, ctx.tenant.id), connected: true };
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return { report: null, connected: false };
    throw e;
  }
}

/** Разбор недели с баланса ИИ. Модель на стоянке (решение 29.11) — ответ parked. */
export async function runV4LostReasons(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { lang: BuyerLang; by: string },
  deps: { db?: V4Db; walletDb?: V4Db; model?: AgentModel; now?: Date } = {},
): Promise<LostResult> {
  const model = deps.model ?? parkedAgentModel;
  if (model === parkedAgentModel) return { ok: false, code: "parked" };
  const db = deps.db ?? v4DbOf(ctx);
  const walletDb = deps.walletDb ?? (await serviceWalletDb());
  return aiLostReasons({
    db,
    walletDb,
    model,
    markupBp: () => shopMarkupBp(db, ctx.tenant.id),
    botId: ctx.tenant.id,
    lang: input.lang,
    by: input.by,
    ...(deps.now ? { now: deps.now } : {}),
  });
}

async function serviceWalletDb(): Promise<V4Db> {
  const { serviceDb } = await import("@/core/db/client.server");
  const { postgrestV4Db } = await import("@/v4/core/db");
  return postgrestV4Db(serviceDb() as unknown as Parameters<typeof postgrestV4Db>[0]);
}
