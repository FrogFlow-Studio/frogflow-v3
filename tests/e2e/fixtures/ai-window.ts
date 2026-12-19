/**
 * ИИ-окно магазина (seed/ai-window.ts, ai-window.spec.ts): отдельный магазин с
 * ИИ-балансом — окно открывается само при входе. Подставная модель (pg-stub)
 * ведёт себя как помощник: зовёт функции панели через call_function.
 */
export const AIWIN_SHOP_ID = "e2e1912a-0000-4000-8000-000000000001";
export const AIWIN_SHOP_NAME = "ИИ-окно";
export const AIWIN_SHOP_SLUG = "e2e-ai-window";
export const AIWIN_SELLER_LOGIN = "e2e_aiwin_seller";
export const AIWIN_SELLER_PASSWORD = "e2e-aiwin-pass-123";
/** Свой промокод у каждого проекта Playwright: телефон и компьютер идут параллельно. */
export const AIWIN_PROMOS = {
  desktop: { id: "e2e1912a-0000-4000-8000-0000000000a1", code: "AIWIN10" },
  phone: { id: "e2e1912a-0000-4000-8000-0000000000a2", code: "AIWIN20" },
} as const;
/** Слова продавца, на которые подставная модель зовёт функции. */
export const AIWIN_ASK_LIST = "покажи промокоды";
export const AIWIN_ASK_DELETE = "удали промокод ";
/** Выключить промокод: запись с откатом (кнопка «↩ Отменить» в ответе). */
export const AIWIN_ASK_OFF = "выключи промокод ";
/** Пульт: на эти слова подставная модель зовёт getClientFn магазина «ИИ-окно». */
export const AIWIN_ASK_CLIENTS = "покажи клиента ИИ-окно";
