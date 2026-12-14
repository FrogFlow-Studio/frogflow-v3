import type { AdminRole } from "@/core/auth/roles";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { parkedAgentModel, type AgentModel } from "@/v4/agent/model";
import { runAssistant, type AssistantLang, type AssistantResult } from "@/v4/assistant/run";
import { shopMarkupBp } from "@/v4/channels/adapt";
import type { V4Db } from "@/v4/core/db";
import { shopReady } from "@/v4/screens/actions";
import { runV4Broadcast } from "./v4-funnels.server";
import { v4DbOf } from "@/v4/core/db";

/**
 * Помощник в панели v4 (блок на странице). Роль — из сессии, не из запроса: действия,
 * которых у роли нет, помощник не получает (assistant/actions.ts). Магазина нет
 * в схеме v4 — помощника нет (как у экранов «Сегодня (v4)» и «Заказы (v4)»: они
 * работают и для магазина в тени, пока его обслуживает v2). Модель на стоянке, пока нет бюджета (решение 29.11):
 * панель честно пишет, что помощник выключен.
 */

export type V4AssistantView =
  | { state: "not_v4" }
  | { state: "off" }
  | { state: "no_access" }
  | {
      state: "reply";
      text: string;
      actions: { name: string; ok: boolean }[];
      confirm: boolean;
    };

export async function askV4Assistant(
  ctx: Pick<TenantContext, "db" | "tenant" | "secrets">,
  input: { text: string; lang: AssistantLang; actor: string; role: AdminRole },
  deps: {
    db?: V4Db;
    walletDb?: V4Db;
    model?: AgentModel;
    markupBp?: () => Promise<number>;
  } = {},
): Promise<V4AssistantView> {
  const db = deps.db ?? v4DbOf(ctx);
  if (!(await shopReady(db, ctx.tenant.id).catch(() => false))) return { state: "not_v4" };
  const walletDb = deps.walletDb ?? (await serviceWalletDb());
  const r: AssistantResult = await runAssistant({
    db,
    walletDb,
    model: deps.model ?? parkedAgentModel,
    markupBp: deps.markupBp ?? (() => shopMarkupBp(db, ctx.tenant.id)),
    botId: ctx.tenant.id,
    actor: input.actor,
    role: input.role,
    channel: "panel",
    text: input.text,
    lang: input.lang,
    modules: ctx.tenant.modules,
    services: {
      broadcast: (b) => runV4Broadcast(ctx, b, { db }),
      giveawayStaff: async () => (await import("./v4-giveaways.server")).giveawayStaff(ctx),
      clubBots: async (productId) =>
        (await import("./v4-streams.server")).loadV4ClubBots(ctx, productId, db),
    },
  });
  if (r.kind === "parked") return { state: "off" };
  if (r.kind === "no_access") return { state: "no_access" };
  if (r.kind === "reply")
    return { state: "reply", text: r.text, actions: r.actions, confirm: Boolean(r.confirm) };
  return { state: "reply", text: r.text, actions: [], confirm: false };
}

async function serviceWalletDb(): Promise<V4Db> {
  const { serviceDb } = await import("@/core/db/client.server");
  const { postgrestV4Db } = await import("@/v4/core/db");
  return postgrestV4Db(serviceDb());
}
