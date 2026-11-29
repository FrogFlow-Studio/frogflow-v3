import type { TenantContext } from "@/core/tenant/resolve.server";
import { listFunnels } from "@/v4/channels/funnel";
import { startFunnel } from "@/v4/channels/funnel-start";
import type { V4Db } from "@/v4/core/db";
import { v4DbOf } from "./v4-today.server";

/**
 * Список воронок магазина v4. Схема не открыта в API — «не подключена»,
 * не сбой. Холста здесь нет: имя, пуск и виды шагов.
 */

export type V4FunnelList =
  | { state: "not_connected" }
  | {
      state: "ready";
      funnels: { id: string; name: string; trigger: string; steps: string[] }[];
    };

const SCHEMA = /schema must be one of|PGRST106/i;

export async function loadV4Funnels(
  ctx: Pick<TenantContext, "db" | "tenant">,
): Promise<V4FunnelList> {
  try {
    const rows = await listFunnels(v4DbOf(ctx), ctx.tenant.id);
    return {
      state: "ready",
      funnels: rows.map((f) => ({
        id: f.id,
        name: f.name,
        trigger: f.triggerValue ? `${f.triggerKind}:${f.triggerValue}` : f.triggerKind,
        steps: f.steps.map((s) => s.kind),
      })),
    };
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message)) return { state: "not_connected" };
    throw e;
  }
}

/**
 * Пуск рассылки. Номер запуска — ключ: тот же номер вторую карточку не шлёт.
 * Новый номер шлёт снова.
 */
export async function runV4Broadcast(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { funnelId: string; runId: string; chatId: string; lang: string },
  db: V4Db = v4DbOf(ctx),
): Promise<{ ok: true; sent: boolean; repeat: boolean } | { ok: false; code: "not_found" }> {
  const funnels = await listFunnels(db, ctx.tenant.id);
  const funnel = funnels.find((f) => f.id === input.funnelId && f.triggerKind === "broadcast");
  if (!funnel) return { ok: false, code: "not_found" };
  const run = await startFunnel(db, {
    botId: ctx.tenant.id,
    channel: "telegram",
    chatId: input.chatId,
    triggerKind: "broadcast",
    triggerValue: funnel.triggerValue,
    windowOpen: true,
    lang: input.lang,
    eventId: input.runId,
  });
  return { ok: true, sent: run.delivery != null, repeat: run.repeat };
}
