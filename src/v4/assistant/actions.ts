import type Anthropic from "@anthropic-ai/sdk";
import { roleAllows, type AdminRole } from "@/core/auth/roles";
import type { V4Db } from "../core/db";
import { ORDER_FILTERS, listProducts, ordersPage, type OrderFilter } from "../core/platform";
import { createPromo, listPromos, setPromoActive } from "../core/promo";
import { setTracking } from "../core/tracking";

/**
 * Действия помощника продавца (план 2А.4). Каждое — та же функция домена, что
 * у кнопки в панели, с той же минимальной ролью: менеджер через помощника не
 * получит прав владельца. Чтение — с роли «наблюдатель», запись — с менеджера.
 * Подтверждение «Да» (2А.8: деньги наружу, рассылка многим, удаление навсегда,
 * реквизиты) — у таких действий confirm: true; их здесь пока нет.
 */

export type ActionCtx = { db: V4Db; botId: string; actor: string };

export type ActionOutcome =
  { ok: true; data: unknown; before?: unknown } | { ok: false; reason: string };

export type AssistantAction = {
  name: string;
  description: string;
  input: Anthropic.Tool["input_schema"];
  minRole: AdminRole;
  write: boolean;
  confirm?: boolean;
  run: (ctx: ActionCtx, input: Record<string, unknown>) => Promise<ActionOutcome>;
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

async function orderByNo(ctx: ActionCtx, no: number) {
  const page = await ordersPage(ctx.db, ctx.botId, { no, limit: 1 });
  return page.rows[0] ?? null;
}

export const ASSISTANT_ACTIONS: AssistantAction[] = [
  {
    name: "shop_brief",
    description:
      "Сводка магазина: заказы и оплаты за сегодня и 7 дней, сколько ждут оплаты, чеков на проверке, открытых дел, товаров и покупателей. Суммы в минорных единицах (копейки/тиыны).",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const rows = await ctx.db.call("shop_brief", { p_bot_id: ctx.botId });
      const brief = rows[0]?.shop_brief;
      return brief ? { ok: true, data: brief } : { ok: false, reason: "no_shop" };
    },
  },
  {
    name: "list_orders",
    description:
      "Последние заказы (до 20) с фильтром: all — все, unpaid — ждут оплаты, ship — оплачены и надо отправить, done — выполнены, closed — отменены или просрочены.",
    input: {
      type: "object",
      properties: { filter: { type: "string", enum: [...ORDER_FILTERS] } },
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const filter = (ORDER_FILTERS as readonly string[]).includes(String(input.filter))
        ? (input.filter as OrderFilter)
        : "all";
      const page = await ordersPage(ctx.db, ctx.botId, { filter, limit: 20 });
      return { ok: true, data: { total: page.total, orders: page.rows } };
    },
  },
  {
    name: "find_order",
    description: "Заказ по номеру: деньги, состояние, покупатель, товары, шаг выдачи, трек-номер.",
    input: {
      type: "object",
      properties: { no: { type: "integer", minimum: 1 } },
      required: ["no"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const no = num(input.no);
      if (!no || no < 1) return { ok: false, reason: "bad_input" };
      const order = await orderByNo(ctx, Math.trunc(no));
      return order ? { ok: true, data: order } : { ok: false, reason: "not_found" };
    },
  },
  {
    name: "list_products",
    description: "Товары магазина: название, вид, статус, цена (минорные единицы), остаток.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({ ok: true, data: await listProducts(ctx.db, ctx.botId) }),
  },
  {
    name: "list_promos",
    description: "Промокоды магазина: код, скидка, лимит, сколько раз использован, включён ли.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({ ok: true, data: await listPromos(ctx.db, ctx.botId) }),
  },
  {
    name: "create_promo",
    description:
      "Создать промокод. kind: percent (value 1–100) или fixed (value в целых деньгах валюты магазина). max_uses — сколько раз всего, once_per_buyer — один раз на покупателя, expires_at — ISO-дата окончания.",
    input: {
      type: "object",
      properties: {
        code: { type: "string" },
        kind: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        max_uses: { type: "integer", minimum: 1 },
        once_per_buyer: { type: "boolean" },
        expires_at: { type: "string" },
      },
      required: ["code", "kind", "value"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const code = str(input.code);
      const kind = input.kind === "fixed" ? "fixed" : input.kind === "percent" ? "percent" : null;
      const value = num(input.value);
      if (!code || !kind || !value || value <= 0) return { ok: false, reason: "bad_input" };
      const expires = str(input.expires_at);
      const r = await createPromo(ctx.db, {
        botId: ctx.botId,
        code,
        kind,
        value: kind === "fixed" ? Math.round(value * 100) : Math.round(value),
        currency: null,
        maxUses: num(input.max_uses),
        oncePerBuyer: input.once_per_buyer === true,
        expiresAt:
          expires && !Number.isNaN(Date.parse(expires)) ? new Date(expires).toISOString() : null,
        by: ctx.actor,
      });
      return r.ok
        ? { ok: true, data: { id: r.id, code: code.toUpperCase() } }
        : { ok: false, reason: r.reason };
    },
  },
  {
    name: "set_promo_active",
    description: "Включить или выключить промокод по коду.",
    input: {
      type: "object",
      properties: { code: { type: "string" }, active: { type: "boolean" } },
      required: ["code", "active"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const code = str(input.code)?.toUpperCase();
      const promo = code
        ? (await listPromos(ctx.db, ctx.botId)).find((p) => p.code === code)
        : null;
      if (!promo) return { ok: false, reason: "not_found" };
      const active = input.active === true;
      const done = await setPromoActive(ctx.db, { botId: ctx.botId, id: promo.id, active });
      return done
        ? {
            ok: true,
            data: { code: promo.code, active },
            before: { code: promo.code, active: promo.active },
          }
        : { ok: false, reason: "not_found" };
    },
  },
  {
    name: "send_tracking",
    description:
      "Отправить покупателю трек-номер или ссылку на отслеживание по номеру заказа (как кнопка на «Сегодня»). Тот же номер второй раз не уходит.",
    input: {
      type: "object",
      properties: { order_no: { type: "integer", minimum: 1 }, text: { type: "string" } },
      required: ["order_no", "text"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const no = num(input.order_no);
      const text = str(input.text);
      if (!no || !text) return { ok: false, reason: "bad_input" };
      const order = await orderByNo(ctx, Math.trunc(no));
      if (!order) return { ok: false, reason: "not_found" };
      const r = await setTracking(ctx.db, {
        botId: ctx.botId,
        orderId: order.orderId,
        text,
        by: ctx.actor,
      });
      return r.ok
        ? {
            ok: true,
            data: { order_no: order.no, outcome: r.value.outcome, tracking: r.value.tracking },
            before: { tracking: order.tracking },
          }
        : { ok: false, reason: r.code };
    },
  },
];

/** Действия, доступные этой роли (бухгалтеру помощник магазина закрыт, как панель v4). */
export function actionsFor(role: AdminRole): AssistantAction[] {
  if (role === "accountant") return [];
  return ASSISTANT_ACTIONS.filter((a) => roleAllows(role, a.minRole));
}

export function toolsOf(actions: AssistantAction[]): Anthropic.Tool[] {
  return actions.map((a) => ({ name: a.name, description: a.description, input_schema: a.input }));
}
