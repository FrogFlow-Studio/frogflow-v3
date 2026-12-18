/**
 * Страница заказа на витрине сама перечитывает уже записанный статус, пока
 * продавец смотрит чек или шлюз ещё не подтвердил оплату. Запись «оплачено»
 * здесь не живёт: страница только показывает то, что уже в заказе.
 */
export const ORDER_PAGE_POLL_MS = 15_000;

export function orderStatusWaits(status: string): boolean {
  return status === "awaiting_payment" || status === "awaiting_confirmation";
}
