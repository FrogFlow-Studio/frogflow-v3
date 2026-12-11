import type { V4Db } from "./db";

/**
 * Промокоды v4 (047). Правила как в v3 (tests/promo-codes.test.ts): код без
 * регистра и пробелов по краям, процент от суммы с округлением, фиксированная
 * скидка не больше суммы, «один раз на покупателя», отменённый заказ код
 * возвращает. Скидку считает и пишет база (v4.apply_promo) под замком кода и
 * заказа; здесь — разбор ответа и подписи.
 */

export const PROMO_REFUSALS = [
  "not_found",
  "expired",
  "exhausted",
  "used",
  "currency",
  "already",
  "locked",
  "zero",
] as const;
export type PromoRefusal = (typeof PROMO_REFUSALS)[number];

export type PromoApplied =
  | { ok: true; code: string; discountMinor: number; totalMinor: number }
  | { ok: false; reason: PromoRefusal };

/** Как код хранится: верхний регистр, без пробелов по краям; не по правилам — null. */
/** Буквы кода (102, 24.2): латиница и кириллица (рус., каз., узб., кырг.), цифры, _ и -. */
export const PROMO_CODE_RE = /^[A-Z0-9А-ЯЁӘҒҚҢӨҰҮҺІЎҲ_-]{3,32}$/u;

export function normalizePromoCode(text: string): string | null {
  const code = text.trim().toUpperCase();
  return PROMO_CODE_RE.test(code) ? code : null;
}

export async function applyPromo(
  db: V4Db,
  input: { botId: string; orderId: string; code: string; by: string },
): Promise<PromoApplied> {
  const code = normalizePromoCode(input.code);
  if (!code) return { ok: false, reason: "not_found" };
  const rows = await db.call("apply_promo", {
    p_bot_id: input.botId,
    p_order_id: input.orderId,
    p_code: code,
    p_by: input.by,
  });
  const r = (rows[0]?.apply_promo ?? {}) as {
    ok?: boolean;
    reason?: string;
    code?: string;
    discount_minor?: number | string;
    total_minor?: number | string;
  };
  if (r.ok === true) {
    return {
      ok: true,
      code: String(r.code),
      discountMinor: Number(r.discount_minor),
      totalMinor: Number(r.total_minor),
    };
  }
  const reason = PROMO_REFUSALS.find((x) => x === r.reason) ?? "not_found";
  return { ok: false, reason };
}

export type OrderPromo = { code: string | null; discountMinor: number; can: boolean };

export async function orderPromo(db: V4Db, botId: string, orderId: string): Promise<OrderPromo> {
  const rows = await db.call("order_promo", { p_bot_id: botId, p_order_id: orderId });
  const r = (rows[0]?.order_promo ?? null) as {
    code?: string | null;
    discount_minor?: number | string;
    can?: boolean;
  } | null;
  return {
    code: r?.code ?? null,
    discountMinor: Number(r?.discount_minor ?? 0),
    can: r?.can === true,
  };
}

export type NewPromo = {
  botId: string;
  code: string;
  kind: "percent" | "fixed";
  /** percent: 1..100; fixed: минорные единицы currency. */
  value: number;
  currency: string | null;
  maxUses: number | null;
  oncePerBuyer: boolean;
  expiresAt: string | null;
  by: string;
};

export async function createPromo(
  db: V4Db,
  p: NewPromo,
): Promise<{ ok: true; id: number } | { ok: false; reason: "bad" | "taken" }> {
  const rows = await db.call("create_promo", {
    p_bot_id: p.botId,
    // Верхний регистр — здесь: upper() базы кириллицу может не поднять (локаль C).
    p_code: p.code.trim().toUpperCase(),
    p_kind: p.kind,
    p_value: Math.round(p.value),
    p_currency: p.currency,
    p_max_uses: p.maxUses,
    p_once: p.oncePerBuyer,
    p_expires_at: p.expiresAt,
    p_by: p.by,
  });
  const r = (rows[0]?.create_promo ?? {}) as {
    ok?: boolean;
    id?: number | string;
    reason?: string;
  };
  if (r.ok === true) return { ok: true, id: Number(r.id) };
  return { ok: false, reason: r.reason === "taken" ? "taken" : "bad" };
}

export type PromoRow = {
  id: number;
  code: string;
  kind: "percent" | "fixed";
  value: number;
  currency: string | null;
  maxUses: number | null;
  oncePerBuyer: boolean;
  active: boolean;
  expiresAt: string | null;
  used: number;
};

export async function listPromos(db: V4Db, botId: string): Promise<PromoRow[]> {
  const rows = await db.call("promo_list", { p_bot_id: botId });
  return rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code),
    kind: r.kind === "fixed" ? "fixed" : "percent",
    value: Number(r.value),
    currency: r.currency == null ? null : String(r.currency),
    maxUses: r.max_uses == null ? null : Number(r.max_uses),
    oncePerBuyer: r.once_per_buyer === true,
    active: r.active === true,
    expiresAt: r.expires_at == null ? null : String(r.expires_at),
    used: Number(r.used ?? 0),
  }));
}

export async function setPromoActive(
  db: V4Db,
  input: { botId: string; id: number; active: boolean },
): Promise<boolean> {
  const rows = await db.call("set_promo_active", {
    p_bot_id: input.botId,
    p_id: input.id,
    p_active: input.active,
  });
  return rows[0]?.set_promo_active === true;
}
