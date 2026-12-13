import type { Tenant } from "@/core/tenant/types";
import { parseMonthly } from "@/core/consultant/budget";
import { servedHere } from "@/core/tenant/directory";
import { planLimits } from "./plans";
import {
  CONNECTION_PRICE,
  MONTHLY_PRICE,
  PLAN_TIERS,
  parsePlan,
  type PlanLimits,
  type PlanTier,
} from "./registry";

/** Месячные лимиты ИИ арендатора; null — не ограничиваем (без плана, по договору). */
export function tenantLimits(tenant: Pick<Tenant, "plan" | "settings">): PlanLimits | null {
  return planLimits(parsePlan(tenant.plan), tenant.settings.billing);
}

/**
 * Можно ли менять клиенту план (правило 6 CLAUDE.md). План переписывает
 * `bots.modules`, а их читает и живой бот на v1: пока клиент не переехал,
 * одна кнопка выключила бы ему модули. Возвращает причину отказа или null.
 */
export function planWriteBlock(tenant: Pick<Tenant, "settings">): string | null {
  // v3 и v4 (servedHere): у магазина v4 модули тоже из плана (10.6); клиента v1 не трогаем.
  return servedHere(tenant)
    ? null
    : "Тариф назначается после переезда клиента на v2: пока его обслуживает v1, модули не трогаем.";
}

export const monthOf = (now = new Date()) => now.toISOString().slice(0, 7);

/** Ключи app_settings со счётчиками расхода ИИ за месяц. */
export const USAGE_KEYS = {
  receipts: "receipt_ocr_usage",
  dialogs: "consultant_dialogs_month",
} as const;

export type PlanUsage = {
  month: string;
  aiDialogs: number;
  receiptChecks: number;
  limits: PlanLimits | null;
};

/** Расход за месяц из значений app_settings — читает панель оператора и админка. */
export function planUsage(
  tenant: Pick<Tenant, "plan" | "settings">,
  values: Partial<Record<string, string | null>>,
  now = new Date(),
): PlanUsage {
  const month = monthOf(now);
  let receipts = 0;
  try {
    const r = JSON.parse(values[USAGE_KEYS.receipts] || "{}") as {
      month?: string;
      monthCount?: number;
    };
    receipts = r.month === month ? Math.max(0, Number(r.monthCount) || 0) : 0;
  } catch {
    receipts = 0;
  }
  return {
    month,
    aiDialogs: parseMonthly(values[USAGE_KEYS.dialogs], month).count,
    receiptChecks: receipts,
    limits: tenantLimits(tenant),
  };
}

/** С какой доли лимита оператору пора предложить план выше. */
export const UPGRADE_HINT_SHARE = 0.8;

export type UpgradeHint = {
  /** near — израсходовано ≥ 80 %, over — лимит исчерпан. */
  level: "near" | "over";
  /** Какие лимиты подходят к концу. */
  what: Array<"aiDialogs" | "receiptChecks">;
  /** План выше; null — уже Business, остаётся свой лимит по договорённости. */
  next: PlanTier | null;
};

/**
 * Подсказка оператору «предложить план выше». Сверх лимита ничего не
 * списывается: диалоги уходят менеджеру, чеки — на ручную проверку, — так
 * что рост клиента видно только здесь.
 */
export function upgradeHint(plan: string | null, usage: PlanUsage): UpgradeHint | null {
  const parsed = parsePlan(plan);
  if (parsed?.kind !== "tier" || !usage.limits) return null;
  const pairs = [
    ["aiDialogs", usage.aiDialogs, usage.limits.aiDialogs],
    ["receiptChecks", usage.receiptChecks, usage.limits.receiptChecks],
  ] as const;
  const what: UpgradeHint["what"] = [];
  let over = false;
  for (const [key, used, limit] of pairs) {
    if (limit == null || limit <= 0) continue; // 0 — ИИ выключен оператором намеренно
    if (used >= limit) over = true;
    if (used >= limit * UPGRADE_HINT_SHARE) what.push(key);
  }
  if (what.length === 0) return null;
  const i = PLAN_TIERS.indexOf(parsed.tier);
  return { level: over ? "over" : "near", what, next: PLAN_TIERS[i + 1] ?? null };
}

export type LimitNotice = {
  key: "aiDialogs" | "receiptChecks";
  used: number;
  limit: number;
  /** Доля лимита в целых процентах, не больше 100 для полоски. */
  percent: number;
  /** near — от 80 %, over — лимит исчерпан. */
  level: "near" | "over";
  /** План выше с ценой из реестра; null — уже Business. */
  next: { tier: PlanTier; monthly: number; connection: number } | null;
};

/**
 * Лимиты тарифа, которые подходят к концу, — для «Обзора» продавца. Цифры и
 * цена плана выше берутся из реестра, не из текста. Ничего не блокирует:
 * сверх лимита диалоги уходят менеджеру, а чеки — на ручную проверку.
 */
export function limitNotices(plan: string | null, usage: PlanUsage): LimitNotice[] {
  const parsed = parsePlan(plan);
  if (parsed?.kind !== "tier" || !usage.limits) return [];
  const nextTier = PLAN_TIERS[PLAN_TIERS.indexOf(parsed.tier) + 1];
  const next = nextTier
    ? { tier: nextTier, monthly: MONTHLY_PRICE[nextTier], connection: CONNECTION_PRICE[nextTier] }
    : null;
  const pairs = [
    ["aiDialogs", usage.aiDialogs, usage.limits.aiDialogs],
    ["receiptChecks", usage.receiptChecks, usage.limits.receiptChecks],
  ] as const;
  const out: LimitNotice[] = [];
  for (const [key, used, limit] of pairs) {
    if (limit == null || limit <= 0) continue; // 0 — выключено оператором намеренно
    if (used < limit * UPGRADE_HINT_SHARE) continue;
    out.push({
      key,
      used,
      limit,
      percent: Math.min(100, Math.floor((used / limit) * 100)),
      level: used >= limit ? "over" : "near",
      next,
    });
  }
  return out;
}
