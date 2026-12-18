/**
 * Настройка автоотмены неоплаченных заказов из чата (core/orders/chat-expire) —
 * без серверных зависимостей, для админки.
 */
export const CHAT_EXPIRE_KEY = "chat_order_expire_hours";
/**
 * Когда автоотмену включили (ISO): заказы, оформленные раньше, она не трогает.
 * Пишет только сервер при включении (saveSettingsFn), продавцу недоступно.
 */
export const CHAT_EXPIRE_SINCE_KEY = "chat_order_expire_since";
/** Не раньше суток: напоминание об оплате уходит до 20 часов после заказа. */
export const CHAT_EXPIRE_HOURS = [24, 48, 72, 168] as const;

/** Часы из настройки; пусто и всё, чего нет в списке, — выключено. */
export function parseChatExpireHours(raw: string | null | undefined): number | null {
  const n = Number(raw);
  return (CHAT_EXPIRE_HOURS as readonly number[]).includes(n) ? n : null;
}

/**
 * Что записать при сохранении часов: при включении из «выкл» — ещё и момент
 * включения, чтобы старые заказы остались как были. Смена срока у уже
 * включённой автоотмены момент не сдвигает; выключение его стирает.
 */
export function chatExpireWrites(
  next: string,
  prevHours: string | null | undefined,
  now: Date,
): Record<string, string> {
  const on = parseChatExpireHours(next);
  if (on === null) return { [CHAT_EXPIRE_KEY]: "", [CHAT_EXPIRE_SINCE_KEY]: "" };
  if (parseChatExpireHours(prevHours) !== null) return { [CHAT_EXPIRE_KEY]: String(on) };
  return { [CHAT_EXPIRE_KEY]: String(on), [CHAT_EXPIRE_SINCE_KEY]: now.toISOString() };
}
