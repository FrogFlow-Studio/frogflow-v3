import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";

/**
 * Тихие часы и отпуск продавца (057): в тихие часы по поясу магазина и до конца
 * дня away_until уведомления продавцу ждут в очереди, утренняя сводка — тоже.
 * Часы — целые 0–23, «с» ≠ «до», через полночь можно (22 → 8).
 */
export type SellerQuiet = {
  quietFrom: number | null;
  quietTo: number | null;
  awayUntil: string | null;
  timezone: string;
};

const hour = (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 23 ? v : null;

export async function readSellerQuiet(db: V4Db, botId: string): Promise<SellerQuiet | null> {
  const r = (await db.call("seller_quiet_settings", { p_bot_id: botId }))[0]
    ?.seller_quiet_settings as Record<string, unknown> | null | undefined;
  if (!r) return null;
  return {
    quietFrom: hour(r.quiet_from),
    quietTo: hour(r.quiet_to),
    awayUntil: typeof r.away_until === "string" ? r.away_until.slice(0, 10) : null,
    timezone: typeof r.timezone === "string" ? r.timezone : "Asia/Almaty",
  };
}

export type QuietInput = {
  quietFrom: number | null;
  quietTo: number | null;
  awayUntil: string | null;
};

/** Проверка ввода: оба часа или ни одного, разные; дата — ГГГГ-ММ-ДД. */
export function checkQuiet(q: QuietInput): QuietInput | null {
  const from = q.quietFrom;
  const to = q.quietTo;
  if ((from === null) !== (to === null)) return null;
  if (from !== null && (hour(from) === null || hour(to) === null || from === to)) return null;
  const away = q.awayUntil?.trim() || null;
  if (away && (!/^\d{4}-\d{2}-\d{2}$/.test(away) || Number.isNaN(Date.parse(`${away}T00:00:00Z`))))
    return null;
  return { quietFrom: from, quietTo: to, awayUntil: away };
}

export async function saveSellerQuiet(
  db: V4Db,
  botId: string,
  input: QuietInput,
): Promise<{ ok: true } | { ok: false; code: "bad_input" | "no_shop" }> {
  const q = checkQuiet(input);
  if (!q) return { ok: false, code: "bad_input" };
  const saved = (
    await db.call("set_seller_quiet", {
      p_bot_id: botId,
      p_from: q.quietFrom,
      p_to: q.quietTo,
      p_away_until: q.awayUntil,
    })
  )[0]?.set_seller_quiet;
  if (typeof saved !== "boolean") throw serverFailure("v4.set_seller_quiet: пустой ответ");
  return saved ? { ok: true } : { ok: false, code: "no_shop" };
}
