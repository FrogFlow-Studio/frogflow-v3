import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "./db";

/**
 * Напоминания о продлении клуба (164), как VIP v3: первое за `first` дней до
 * конца срока, второе за `second` (меньше первого); second = null — второго нет.
 */
export type ClubWarnDays = { first: number; second: number | null };

export const CLUB_WARN_MAX = 30;
export const CLUB_WARN_DEFAULT: ClubWarnDays = { first: 3, second: 1 };

export function validClubWarnDays(d: ClubWarnDays): boolean {
  return (
    Number.isInteger(d.first) &&
    d.first >= 1 &&
    d.first <= CLUB_WARN_MAX &&
    (d.second === null || (Number.isInteger(d.second) && d.second >= 1 && d.second < d.first))
  );
}

/** Как v3 resolveWarnWindows: пусто или мусор — 3 и 1; второе не меньше первого — first − 1. */
export function clubWarnFromV3(raw1: string | null, raw2: string | null): ClubWarnDays {
  let first = parseInt(raw1 || "3", 10);
  let second = parseInt(raw2 || "1", 10);
  if (!Number.isFinite(first) || first < 1) first = 3;
  if (first > CLUB_WARN_MAX) first = CLUB_WARN_MAX;
  if (!Number.isFinite(second) || second < 1) second = 1;
  if (second >= first) second = first - 1;
  return { first, second: second >= 1 ? second : null };
}

export async function clubWarnDays(db: V4Db, botId: string): Promise<ClubWarnDays> {
  const row = (await db.call("club_warn_days", { p_bot_id: botId }))[0];
  if (!row) return CLUB_WARN_DEFAULT;
  return {
    first: Number(row.first_days),
    second: row.second_days == null ? null : Number(row.second_days),
  };
}

export async function setClubWarnDays(
  db: V4Db,
  input: { botId: string } & ClubWarnDays,
): Promise<{ ok: true; value: ClubWarnDays } | { ok: false; code: "bad_days" }> {
  if (!validClubWarnDays(input)) return { ok: false, code: "bad_days" };
  const r = (
    await db.call("set_club_warn_days", {
      p_bot_id: input.botId,
      p_first: input.first,
      p_second: input.second,
    })
  )[0]?.set_club_warn_days;
  if (r === undefined) throw serverFailure("v4.set_club_warn_days: пустой ответ");
  if (r !== true) return { ok: false, code: "bad_days" };
  return { ok: true, value: { first: input.first, second: input.second } };
}
