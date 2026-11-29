/**
 * «Сегодня (v4)» (seed/v4-today.ts, v4-today.spec.ts): магазины, открытые в схеме v4
 * подставной базы (PGlite с migrations/v4). На каждый проект Playwright — свой магазин
 * и свой заказ с чеком: принять чек можно один раз.
 */
export const V4T_PROJECTS = ["desktop", "phone"] as const;
export const V4T_SHOP_IDS = [
  "e2e00000-0000-4000-8000-0000000004a1",
  "e2e00000-0000-4000-8000-0000000004a2",
];
export const V4T_SHOP_NAMES = ["Магазин v4 десктоп", "Магазин v4 телефон"];
export const V4T_SELLER_LOGINS = ["e2e_v4t_desktop", "e2e_v4t_phone"];
export const V4T_SELLER_PASSWORD = "e2e-v4t-pass-123";
export const V4T_PRODUCT_TITLE = "Гайд по уходу";
/** 12 000 ₸ в минорных единицах (тиынах). */
export const V4T_PRICE_MINOR = 1_200_000;
