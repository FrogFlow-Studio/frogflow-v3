import type { V4Db } from "../core/db";
import { gate } from "./gifts";

/**
 * Приглашение друга в v4 (077): запись «кто кого привёл» и бонус пригласившему —
 * только за оплаченный заказ друга. Магазин не на v4 эти записи не получает.
 */
export async function saveReferral(
  db: V4Db,
  input: { botId: string; friendId: string; referrerId: string; servedBy?: string | null },
): Promise<{ ok: true } | { ok: false; code: "not_v4" }> {
  const g = gate(input.servedBy);
  if (!g.ok) return g;
  await db.call("save_referral", {
    p_bot_id: input.botId,
    p_friend_id: input.friendId,
    p_referrer_id: input.referrerId,
  });
  return { ok: true };
}

export async function grantReferralBonus(
  db: V4Db,
  input: { botId: string; orderId: string; bonusMinor: number; servedBy?: string | null },
): Promise<{ ok: true; amountMinor: number } | { ok: false; code: "not_v4" }> {
  const g = gate(input.servedBy);
  if (!g.ok) return g;
  const amount = Number(
    (
      await db.call("grant_referral_bonus", {
        p_bot_id: input.botId,
        p_order_id: input.orderId,
        p_bonus_minor: input.bonusMinor,
      })
    )[0]?.grant_referral_bonus ?? 0,
  );
  return { ok: true, amountMinor: amount };
}
