import { computeState, type OverduePolicy } from "@/core/billing/subscription";

/**
 * Кому открыт ИИ в конструкторе (решение Якова 25.12.2026): на бесплатной неделе закрыт,
 * открывается сразу при переходе на подписку. Вызовы оплачивает ИИ-баланс магазина.
 */
export type AiAccess =
  | "ok"
  /** На платформе нет ключа ИИ или это предпросмотр. */
  | "off"
  /** Бесплатная неделя идёт или кончилась, а подписки за ней нет. */
  | "trial"
  /** Срок подписки не записан, кончился вместе с отсрочкой, или магазин приостановлен. */
  | "unpaid";

export function aiAccess(p: {
  aiOn: boolean;
  suspended: boolean;
  trialUntil: string | undefined;
  expiresAt: string | null;
  policy: OverduePolicy;
  now?: Date;
}): AiAccess {
  if (!p.aiOn) return "off";
  if (p.suspended) return "unpaid";
  // Оплата сдвигает срок за последний день пробного: так же считает trialState.
  if (p.trialUntil && !(p.expiresAt && p.expiresAt.slice(0, 10) > p.trialUntil)) return "trial";
  const { state } = computeState(p.expiresAt, p.policy, p.now);
  return state === "no_data" || state === "grace_over" ? "unpaid" : "ok";
}
