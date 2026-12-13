import { attempt, type V4Db, type V4Result } from "./db";

/**
 * Правило оплаты магазина v4 (135, перенос v3 payment_mode / deposit_percent):
 * сколько брать сразу за заказ с физическим товаром. Сумму «сейчас» считает
 * база (v4.order_pay_now), здесь только запись правила и разбор значений v3.
 */
export const PAYMENT_MODES = ["full", "deposit", "on_receipt"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** Значения v3 как есть → правило v4; мусор — «всё сразу», процент 1–100 (иначе 30, как в v3). */
export function paymentModeOf(
  mode: unknown,
  percent: unknown,
): { mode: PaymentMode; percent: number } {
  const m = PAYMENT_MODES.includes(mode as PaymentMode) ? (mode as PaymentMode) : "full";
  const raw = Number(percent);
  const p = Number.isInteger(raw) && raw >= 1 && raw <= 100 ? raw : 30;
  return { mode: m, percent: p };
}

export function setPaymentMode(
  db: V4Db,
  input: { botId: string; mode: PaymentMode; percent: number },
): Promise<V4Result<true>> {
  return attempt(async () => {
    await db.call("set_payment_mode", {
      p_bot_id: input.botId,
      p_mode: input.mode,
      p_percent: input.percent,
    });
    return true as const;
  });
}
