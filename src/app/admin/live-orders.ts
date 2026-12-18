import { useRouter } from "@tanstack/react-router";
import { orderStampFn, ordersStampFn } from "@/app/admin/orders.functions";
import { useLiveStamp } from "@/app/live-stamp";
import { stampKey } from "@/core/orders/live";

/**
 * Заказы без перезагрузки: пока вкладка видна, раз в `intervalMs` спросить
 * отпечаток заказов и перечитать загрузчики страницы, только если он
 * изменился.
 */
export function useLiveOrders(intervalMs = 10_000): void {
  const router = useRouter();
  useLiveStamp(
    () => ordersStampFn(),
    stampKey,
    () => router.invalidate(),
    intervalMs,
  );
}

/**
 * Карточка заказа без перезагрузки: оплату, смену статуса или правку с другой
 * вкладки, из бота или от покупателя видно сразу. Спрашивает только время
 * правки этого заказа, а не всю ленту. Поля ввода карточки неуправляемые или
 * держат своё состояние — перечитывание не стирает то, что продавец набирает.
 */
export function useLiveOrder(id: number, intervalMs = 15_000): void {
  const router = useRouter();
  useLiveStamp(
    () => orderStampFn({ data: { id } }),
    (s) => s.updatedAt ?? "",
    () => router.invalidate(),
    intervalMs,
    String(id),
  );
}
