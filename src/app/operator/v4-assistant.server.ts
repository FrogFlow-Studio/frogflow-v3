import { serviceDb } from "@/core/db/client.server";
import { tenantDirectory } from "@/core/tenant/resolve.server";
import { parkedAgentModel, type AgentModel } from "@/v4/agent/model";
import { runOperatorAssistant, type OperatorServices } from "@/v4/assistant/operator";
import { postgrestV4Db, type V4Db } from "@/v4/core/db";
import { clientCard } from "@/v4/screens/operator-desk";

/**
 * Помощник оператора в пульте (план 2А). Сервисная роль: оператор видит все
 * магазины v4. Модель на стоянке, пока нет бюджета (решение 29.11): пульт пишет,
 * что помощник выключен. «Оплачено» помощник не ставит.
 */

export type V4OperatorAssistantView =
  { state: "off" } | { state: "reply"; text: string; actions: { name: string; ok: boolean }[] };

/** Карточка клиента тем же текстом, что v4ClientCardFn на странице клиента. */
export async function v4ClientCardText(botId: string): Promise<string> {
  const client = await (await import("./operator.server")).getClient(botId);
  return clientCard({
    botId: client.id,
    name: client.name,
    niche: client.verticalTitle,
    modules: Object.entries(client.modules)
      .filter(([, on]) => on)
      .map(([key]) => key),
    tokenSet: client.telegram.connected,
    channels: [
      ...(client.telegram.connected ? ["Telegram"] : []),
      ...client.zernio.accounts.map((a) => a.platform),
    ],
    team: client.ownerName ? [client.ownerName] : [],
    note: client.notes ?? "",
    paused: client.status !== "active",
    servedBy: client.servedBy ?? "",
  });
}

export async function askV4OperatorAssistant(
  input: { text: string; actor: string },
  deps: { db?: V4Db; model?: AgentModel; services?: OperatorServices } = {},
): Promise<V4OperatorAssistantView> {
  const r = await runOperatorAssistant({
    db: deps.db ?? postgrestV4Db(serviceDb()),
    model: deps.model ?? parkedAgentModel,
    actor: input.actor,
    text: input.text,
    lang: "ru",
    services: deps.services ?? {
      names: tenantDirectory,
      clientCard: v4ClientCardText,
      prepareMove: async (botId, by) =>
        (await import("./v4-move.server")).prepareMoveFor(botId, by),
      switchMove: async (botId, action, by) =>
        (await import("./v4-move.server")).switchMoveFor(botId, action, by),
    },
  });
  if (r.kind === "parked") return { state: "off" };
  return { state: "reply", text: r.text, actions: r.kind === "reply" ? r.actions : [] };
}
