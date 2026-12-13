import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "./db";

/**
 * Баллы v4 в чате и панели (121, модуль loyalty). Книга — v4.points (002): только
 * дописывается, начисление при полной оплате по проценту магазина, возврат
 * списанного при отмене и истечении. Сколько можно списать и саму запись решает
 * база (points_offer, apply_points) под замком заказа и покупателя; здесь — разбор
 * ответа.
 */

export type OrderPoints = {
  balance: number;
  /** Уже списано на этот заказ. */
  used: number;
  usedMinor: number;
  /** Можно списать сейчас (0 — нельзя: нет баланса, процента, заказ с деньгами). */
  canPoints: number;
  canMinor: number;
};

export async function orderPoints(db: V4Db, botId: string, orderId: string): Promise<OrderPoints> {
  const r = (await db.call("order_points", { p_bot_id: botId, p_order_id: orderId }))[0]
    ?.order_points as Record<string, unknown> | null | undefined;
  return {
    balance: Number(r?.balance ?? 0),
    used: Number(r?.used ?? 0),
    usedMinor: Number(r?.used_minor ?? 0),
    canPoints: Number(r?.can_points ?? 0),
    canMinor: Number(r?.can_minor ?? 0),
  };
}

export type PointsApplied =
  | { ok: true; points: number; discountMinor: number; totalMinor: number }
  | { ok: false; reason: "not_found" | "already" | "locked" | "nothing" };

export async function applyPoints(
  db: V4Db,
  input: { botId: string; orderId: string; by: string },
): Promise<PointsApplied> {
  const r = (
    await db.call("apply_points", {
      p_bot_id: input.botId,
      p_order_id: input.orderId,
      p_by: input.by,
    })
  )[0]?.apply_points as Record<string, unknown> | undefined;
  if (!r) throw serverFailure("v4.apply_points: пустой ответ");
  if (r.ok === true)
    return {
      ok: true,
      points: Number(r.points),
      discountMinor: Number(r.discount_minor),
      totalMinor: Number(r.total_minor),
    };
  const reason = (["not_found", "already", "locked", "nothing"] as const).find(
    (x) => x === r.reason,
  );
  return { ok: false, reason: reason ?? "nothing" };
}

export type PointsSettings = {
  earnPct: number;
  redeemPct: number;
  baseCurrency: string;
  /** Сколько баллов сейчас на руках у всех покупателей магазина. */
  outstanding: number;
};

export async function pointsSettings(db: V4Db, botId: string): Promise<PointsSettings | null> {
  const r = (await db.call("points_settings", { p_bot_id: botId }))[0]?.points_settings as
    Record<string, unknown> | null | undefined;
  if (!r) return null;
  return {
    earnPct: Number(r.earn_pct),
    redeemPct: Number(r.redeem_pct),
    baseCurrency: String(r.base_currency),
    outstanding: Number(r.outstanding),
  };
}

/** Проценты 0–100 с точностью до сотых; не число или вне границ — RangeError. */
export function normalizePointsRate(v: unknown): number {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 100)
    throw new RangeError("Процент баллов — от 0 до 100.");
  return Math.round(n * 100) / 100;
}

export async function setPointsRates(
  db: V4Db,
  input: { botId: string; earnPct: number; redeemPct: number },
): Promise<{ earnPct: number; redeemPct: number }> {
  const r = (
    await db.call("set_points_rates", {
      p_bot_id: input.botId,
      p_earn: normalizePointsRate(input.earnPct),
      p_redeem: normalizePointsRate(input.redeemPct),
    })
  )[0]?.set_points_rates as Record<string, unknown> | undefined;
  if (!r) throw serverFailure("v4.set_points_rates: пустой ответ");
  return { earnPct: Number(r.earn_pct), redeemPct: Number(r.redeem_pct) };
}
