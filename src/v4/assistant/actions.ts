import type Anthropic from "@anthropic-ai/sdk";
import { roleAllows, type AdminRole } from "@/core/auth/roles";
import { type ActionCtx, type AssistantAction, num } from "./actions/kit";
import { ORDERS_ACTIONS } from "./actions/orders";
import { CATALOG_ACTIONS } from "./actions/catalog";
import { MARKETING_ACTIONS } from "./actions/marketing";
import { BUYERS_ACTIONS } from "./actions/buyers";
import { SCHOOL_ACTIONS } from "./actions/school";
import { CLUB_ACTIONS } from "./actions/club";
import { SETTINGS_ACTIONS } from "./actions/settings";
import { COMPOSITE_ACTIONS } from "./actions/composite";
import { TICKET_ACTIONS } from "./actions/tickets";
import { PIPELINE_ACTIONS } from "./actions/pipeline";
import { LIMITED_OFFER_ACTIONS } from "./actions/offers";
import { ORDER_DOC_ACTIONS } from "./actions/docs";
import { CRM_ACTIONS } from "./actions/crm";

export type { ActionCtx, ActionOutcome, AssistantAction, AssistantServices } from "./actions/kit";

/**
 * Действия помощника продавца (план 2А.4). Каждое — та же функция домена, что
 * у кнопки в панели, с той же минимальной ролью: менеджер через помощника не
 * получит прав владельца. Чтение — с роли «наблюдатель», запись — с менеджера.
 * Подтверждение «Да» (2А.8: деньги наружу, рассылка многим, удаление навсегда,
 * реквизиты) — у таких действий confirm: true: модель их только предлагает,
 * выполняет ответ «Да» того же человека (run.ts, 050).
 *
 * Действия разложены по разделам в `actions/*` (21.7); здесь — сборка списка,
 * журнал и откат.
 */

export const ASSISTANT_ACTIONS: AssistantAction[] = [
  ...ORDERS_ACTIONS,
  ...CATALOG_ACTIONS,
  ...MARKETING_ACTIONS,
  ...BUYERS_ACTIONS,
  ...SCHOOL_ACTIONS,
  ...CLUB_ACTIONS,
  ...SETTINGS_ACTIONS,
  ...COMPOSITE_ACTIONS,
  ...TICKET_ACTIONS,
  ...PIPELINE_ACTIONS,
  ...LIMITED_OFFER_ACTIONS,
  ...ORDER_DOC_ACTIONS,
  ...CRM_ACTIONS,
  {
    name: "recent_actions",
    description:
      "Что помощник делал в магазине за 7 дней: номер записи, кто попросил, действие, вход, итог, откатано ли. Номер нужен для undo_action.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({
      ok: true,
      data: await ctx.db.call("assistant_recent", { p_bot_id: ctx.botId, p_limit: 10 }),
    }),
  },
  {
    name: "undo_action",
    description:
      "Откатить действие помощника по номеру записи из recent_actions (в течение 7 дней). Отправленное покупателю сообщение не откатывается.",
    input: {
      type: "object",
      properties: { log_id: { type: "integer", minimum: 1 } },
      required: ["log_id"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const id = num(input.log_id);
      if (!id) return { ok: false, reason: "bad_input" };
      const r = await undoAssistantAction(ctx, Math.trunc(id));
      return r.ok ? { ok: true, data: { undone: r.action } } : { ok: false, reason: r.reason };
    },
  },
];

/**
 * Откат записи журнала. Отметку undone_at ставит условная запись до отката
 * (assistant_claim_undo): второе нажатие ничего не делает. Не вышло — отметку снимаем.
 */
export async function undoAssistantAction(
  ctx: ActionCtx,
  logId: number,
): Promise<
  | { ok: true; action: string }
  | {
      ok: false;
      reason: "not_found" | "not_undoable" | "sent_to_buyer" | "failed" | "not_allowed";
    }
> {
  const rows = await ctx.db.call("assistant_claim_undo", { p_bot_id: ctx.botId, p_log_id: logId });
  const entry = rows[0]?.assistant_claim_undo as
    { action: string; input: unknown; output: unknown; before: unknown } | null | undefined;
  if (!entry) return { ok: false, reason: "not_found" };
  const action = ASSISTANT_ACTIONS.find((a) => a.name === entry.action);
  // Менеджер не откатит реквизиты владельца или настройки администратора: откат —
  // та же запись, что и само действие, с той же минимальной ролью.
  if (action && !roleAllows(ctx.role ?? "viewer", action.minRole)) {
    await ctx.db.call("assistant_unclaim_undo", { p_bot_id: ctx.botId, p_log_id: logId });
    return { ok: false, reason: "not_allowed" };
  }
  let undone = false;
  if (action?.undo) undone = await action.undo(ctx, entry).catch(() => false);
  if (!undone) {
    await ctx.db.call("assistant_unclaim_undo", { p_bot_id: ctx.botId, p_log_id: logId });
    return {
      ok: false,
      reason: action?.undo ? "failed" : action?.sendsToBuyer ? "sent_to_buyer" : "not_undoable",
    };
  }
  return { ok: true, action: entry.action };
}

/** Действия, доступные этой роли (бухгалтеру помощник магазина закрыт, как панель v4). */
/** Действие модуля без модуля закрыто: и в вызове, и при «Да» на предложение. */
export function moduleClosed(action: AssistantAction, ctx: ActionCtx): boolean {
  return action.module !== undefined && ctx.modules?.[action.module] !== true;
}

export function actionsFor(role: AdminRole): AssistantAction[] {
  if (role === "accountant") return [];
  return ASSISTANT_ACTIONS.filter((a) => roleAllows(role, a.minRole));
}

export function toolsOf(actions: AssistantAction[]): Anthropic.Tool[] {
  return actions.map((a) => ({ name: a.name, description: a.description, input_schema: a.input }));
}
