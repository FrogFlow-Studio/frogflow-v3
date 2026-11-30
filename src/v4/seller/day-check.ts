import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";

/**
 * Сверка дня (061): «пришло / по заказам / разница» за день по поясу магазина,
 * по валютам, и строки расхождений. Только чтение книги v4.
 */
export type DayCheckLineKind = "short" | "over" | "other_currency" | "cancelled" | "no_order";
export type DayCheckLine = {
  kind: DayCheckLineKind;
  orderId: string | null;
  no: number | null;
  currency: string;
  came: number;
  expected: number;
  diff: number;
  refs: string[];
};
export type DayCheckCurrency = {
  currency: string;
  came: number;
  expected: number;
  diff: number;
  refunds: number;
};
export type DayCheck = {
  day: string;
  timezone: string;
  currencies: DayCheckCurrency[];
  lines: DayCheckLine[];
  linesTotal: number;
};

const n = (v: unknown) => Number(v ?? 0) || 0;
const KINDS: readonly DayCheckLineKind[] = [
  "short",
  "over",
  "other_currency",
  "cancelled",
  "no_order",
];

/** null — магазина v4 нет. День — 'YYYY-MM-DD'; null — сегодня по поясу магазина. */
export async function dayCheck(
  db: V4Db,
  botId: string,
  day: string | null,
  limit = 100,
): Promise<DayCheck | null> {
  if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day))
    throw serverFailure("v4.day_check: неверный день");
  const rows = await db.call("day_check", { p_bot_id: botId, p_day: day, p_limit: limit });
  const raw = rows[0]?.day_check as Record<string, unknown> | null | undefined;
  if (!raw) return null;
  const cur = Array.isArray(raw.currencies) ? (raw.currencies as Record<string, unknown>[]) : [];
  const lines = Array.isArray(raw.lines) ? (raw.lines as Record<string, unknown>[]) : [];
  return {
    day: String(raw.day ?? day ?? "").slice(0, 10),
    timezone: String(raw.timezone ?? ""),
    currencies: cur.map((c) => ({
      currency: String(c.currency),
      came: n(c.came),
      expected: n(c.expected),
      diff: n(c.diff),
      refunds: n(c.refunds),
    })),
    lines: lines.map((l) => ({
      kind: (KINDS as readonly unknown[]).includes(l.kind) ? (l.kind as DayCheckLineKind) : "over",
      orderId: typeof l.order_id === "string" ? l.order_id : null,
      no: l.no == null ? null : n(l.no),
      currency: String(l.currency),
      came: n(l.came),
      expected: n(l.expected),
      diff: n(l.diff),
      refs: Array.isArray(l.refs) ? l.refs.map(String) : [],
    })),
    linesTotal: n(raw.lines_total),
  };
}

/** Сегодняшний день по поясу магазина (для поля даты по умолчанию). */
export function shopToday(timezone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}
