import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Locale } from "@/core/i18n/locale";
import type { LanguageAsker } from "@/core/orders/deliver-order";
import { orderPageUrl } from "./web-order-view";

/**
 * Язык файлов при выдаче вне Telegram (Instagram, WhatsApp, сайт, письмо):
 * кнопок в переписке нет, поэтому покупатель выбирает язык на странице заказа.
 * Позиция ждёт ответа, заказ остаётся «выдаётся»; все языки сразу не уходят.
 * Сообщение со ссылкой — одно на заказ, сколько бы позиций ни ждало выбора.
 */
const PICK_TEXT: Record<Locale, (url: string) => string> = {
  ru: (url) => `Оплата получена ✅ Выберите язык материалов на странице заказа: ${url}`,
  kk: (url) => `Төлем алынды ✅ Материалдардың тілін тапсырыс бетінде таңдаңыз: ${url}`,
  en: (url) =>
    `Payment received ✅ Choose the language of your materials on the order page: ${url}`,
  uz: (url) => `To‘lov qabul qilindi ✅ Materiallar tilini buyurtma sahifasida tanlang: ${url}`,
};

/**
 * `notify` — отправить текст в переписку покупателя; без него (заказ с сайта)
 * покупатель уже на странице заказа, и она сама покажет выбор.
 */
export function orderPageLanguageAsker(
  ctx: TenantContext,
  orderId: number,
  locale: Locale,
  notify?: (text: string) => Promise<boolean>,
): LanguageAsker {
  let asked: Promise<boolean> | null = null;
  return () =>
    (asked ??= (async () => {
      const url = await orderPageUrl(ctx, orderId);
      // Страницы заказа у магазина нет — спросить негде: позиция не выдана, продавец увидит сбой.
      if (!url) return false;
      return notify ? notify(PICK_TEXT[locale](url)) : true;
    })());
}
