/**
 * Магазин на v4 целиком (seed/v4-live.ts, v4-live.spec.ts): served_by = "v4", вебхук
 * Telegram, картинки /api/img и кроны v4 идут через настоящие маршруты сборки.
 * Один магазин на весь прогон: у каждого проекта Playwright свой покупатель.
 */
export const V4L_SHOP_ID = "e2e00000-0000-4000-8000-0000000004b1";
export const V4L_SHOP_NAME = "Магазин на v4";
export const V4L_TOKEN = "700000051:E2E-v4l-token";
export const V4L_OWNER_TG = 500000051;
export const V4L_PRODUCT_TITLE = "Курс письма v4";
export const V4L_PHOTO = "v4/e2e-cover.png";
export const V4L_KASPI = "Kaspi Gold 4400 0000 1111 2222";
/** Покупатели по проектам Playwright: повтор апдейтов одного человека не мешает другому. */
export const V4L_BUYERS: Record<string, number> = { desktop: 900000051, phone: 900000052 };
/** Вход продавца магазина v4: «Настройки» v4-линии (карточка CRM v4). */
export const V4L_SELLER_LOGIN = "e2e_v4l_seller";
export const V4L_SELLER_PASSWORD = "e2e-v4l-pass-123";
