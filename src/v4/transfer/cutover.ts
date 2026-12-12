import { laneOf } from "@/core/tenant/directory";

/**
 * Переезд одного магазина. Пока кнопки и книга не держат день без модели,
 * флаг не ставим. Откат — обратный флаг, строки назад руками не переносятся.
 * Запись флага этот модуль не делает: её включает отдельное «да».
 */

export function canCutOver(input: {
  buttonsGreen: boolean;
  bookGreen: boolean;
  aiOn: boolean;
  shadowGreen: boolean;
}): boolean {
  if (!input.buttonsGreen || !input.bookGreen) return false;
  if (input.aiOn && !input.shadowGreen) return false;
  return true;
}

/** Куда встал бы флаг, если переезд разрешён. Без разрешения — null, запись нечем. */
export function servedByAfter(action: "switch" | "rollback", allowed: boolean): "v4" | "v2" | null {
  if (!allowed) return null;
  return action === "rollback" ? "v2" : "v4";
}

/**
 * Магазин на v4 снимается с v4 только откатом из пульта переезда: тот сверяет
 * открытые заказы v4. Ручной флаг (оператор, массовый переезд, API) его не трогает.
 */
export function manualServedByRefused(current: unknown): boolean {
  return laneOf(typeof current === "string" ? current : null) === "v4";
}

export const MANUAL_SERVED_BY_REFUSAL =
  "Магазин на v4: вернуть его на v3 можно только откатом в пульте переезда.";
