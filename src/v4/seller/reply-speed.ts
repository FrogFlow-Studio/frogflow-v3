import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";

/**
 * Скорость ответа бота (062): за последние дни — сколько ответов, медиана и 90-й
 * процентиль времени от входящего до готового ответа, сколько дольше 10 секунд.
 */
export type ReplySpeed = {
  days: number;
  replies: number;
  medianMs: number | null;
  p90Ms: number | null;
  over10s: number;
  model: number;
  fallback: number;
};

const n = (v: unknown) => Number(v ?? 0) || 0;
const ms = (v: unknown) => (v == null ? null : n(v));

export async function replySpeed(
  db: V4Db,
  botId: string,
  days = 7,
  now?: Date,
): Promise<ReplySpeed> {
  const raw = (
    await db.call("reply_speed", {
      p_bot_id: botId,
      p_days: days,
      ...(now ? { p_now: now.toISOString() } : {}),
    })
  )[0]?.reply_speed as Record<string, unknown> | null | undefined;
  if (!raw) throw serverFailure("v4.reply_speed: пустой ответ");
  return {
    days: n(raw.days),
    replies: n(raw.replies),
    medianMs: ms(raw.median_ms),
    p90Ms: ms(raw.p90_ms),
    over10s: n(raw.over_10s),
    model: n(raw.model),
    fallback: n(raw.fallback),
  };
}

/** «2,1 с» на языке продавца; меньше секунды — «0,4 с». */
export function secondsText(msValue: number, locale: string): string {
  return `${(msValue / 1000).toLocaleString(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}`;
}
