import type Anthropic from "@anthropic-ai/sdk";
import { type AdminRole } from "@/core/auth/roles";
import type { ModuleKey } from "@/core/modules/registry";
import { type V4Db } from "../../core/db";
import { listProducts, ordersPage } from "../../core/platform";

/** Общие типы и разбор входа для действий помощника (actions.ts и actions/*). */

/** То, что живёт за пределами базы (Telegram), подставляет вызывающий. */
export type AssistantServices = {
  broadcast?: (input: { funnelId: string; runId: string }) => Promise<unknown>;
  /** Telegram id сотрудников магазина: в розыгрыше они не побеждают. */
  giveawayStaff?: () => Promise<string[]>;
  /** Боты чатов клуба: кто шлёт ссылки и исключает, админ ли в чате (только чтение Telegram). */
  clubBots?: (productId: string) => Promise<unknown>;
};

export type ActionCtx = {
  db: V4Db;
  botId: string;
  actor: string;
  services?: AssistantServices;
  /** Номер подтверждённого предложения: ключ «один раз» для рассылки. */
  confirmId?: number;
  /** Модули тарифа магазина: действие модуля без него закрыто, как в панели. */
  modules?: Partial<Record<ModuleKey, boolean>>;
  /** Роль собеседника: откат чужого действия — только если роль разрешает само действие. */
  role?: AdminRole;
};

export type ActionOutcome =
  { ok: true; data: unknown; before?: unknown } | { ok: false; reason: string };

export type AssistantAction = {
  name: string;
  description: string;
  input: Anthropic.Tool["input_schema"];
  minRole: AdminRole;
  write: boolean;
  confirm?: boolean;
  /** Модуль тарифа, без которого действие закрыто (module_off), как кнопка в панели. */
  module?: ModuleKey;
  /**
   * Действие пишет покупателю (21.2): отменить его нельзя, сообщение уже у него.
   * Описание говорит это модели заранее, откат отвечает `sent_to_buyer`.
   */
  sendsToBuyer?: true;
  run: (ctx: ActionCtx, input: Record<string, unknown>) => Promise<ActionOutcome>;
  /**
   * Откат из журнала (2А.8 п.2): вернуть «было». Нет — действие не откатывается
   * (сообщение покупателю уже ушло). true — вернули.
   */
  undo?: (
    ctx: ActionCtx,
    entry: { input: unknown; output: unknown; before: unknown },
  ) => Promise<boolean>;
};

export type NotifyPrefs = Record<"receipts" | "questions" | "orders" | "stock", boolean>;

/** Галочки уведомлений сейчас: та же функция, что решает, пускать ли сообщение. */
export async function notifyPrefs(ctx: ActionCtx): Promise<NotifyPrefs | null> {
  const out: Partial<NotifyPrefs> = {};
  for (const k of ["receipts", "questions", "orders", "stock"] as const) {
    const v = (await ctx.db.call("notify_allowed", { p_bot_id: ctx.botId, p_kind: k }))[0]
      ?.notify_allowed;
    if (typeof v !== "boolean") return null;
    out[k] = v;
  }
  return out as NotifyPrefs;
}

export async function saveNotifyPrefs(ctx: ActionCtx, p: NotifyPrefs): Promise<boolean> {
  const rows = await ctx.db.call("set_notify_prefs", {
    p_bot_id: ctx.botId,
    p_receipts: p.receipts,
    p_questions: p.questions,
    p_orders: p.orders,
    p_stock: p.stock,
  });
  return rows[0]?.set_notify_prefs === true;
}

export const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;
export const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

export async function productByTitle(ctx: ActionCtx, title: string) {
  const matches = (await listProducts(ctx.db, ctx.botId)).filter(
    (p) => p.title.toLowerCase() === title.toLowerCase(),
  );
  if (matches.length !== 1)
    return { ok: false as const, reason: matches.length ? "ambiguous" : "not_found" };
  return { ok: true as const, product: matches[0]! };
}

export const PAY_KINDS = [
  "transfer",
  "prodamus",
  "apipay",
  "robokassa",
  "stripe",
  "kaspi",
  "nowpayments",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const uuid = (v: unknown): string | null => {
  const s = str(v);
  return s && UUID.test(s) ? s.toLowerCase() : null;
};
export const schoolBy = (ctx: ActionCtx) => `seller:assistant:${ctx.actor}`;
export const PROFILE_FIELDS = [
  "shop_name",
  "about",
  "payment_terms",
  "delivery_terms",
  "tone",
] as const;

export async function orderByNo(ctx: ActionCtx, no: number) {
  const page = await ordersPage(ctx.db, ctx.botId, { no, limit: 1 });
  return page.rows[0] ?? null;
}
