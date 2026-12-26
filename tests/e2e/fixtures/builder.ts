/** Конструктор «Свой бот» (seed/builder.ts, builder.spec.ts): свой магазин у каждого проекта Playwright. */
const shop = (n: number, project: string) => ({
  id: `e2e25120-0000-4000-8000-00000000000${n}`,
  name: `Свой бот ${project}`,
  slug: `e2e-builder-${project}`,
  login: `e2e_builder_${project}`,
});
export const BUILDER_PASSWORD = "e2e-builder-pass-123";
export const BUILDER_SHOPS = { desktop: shop(1, "desktop"), phone: shop(2, "phone") } as const;
/** Те же условия, бот собирается с пустого листа. */
export const BUILDER_BLANK = {
  desktop: shop(4, "blank-desktop"),
  phone: shop(5, "blank-phone"),
} as const;
/** С пустого листа собирается логика: ветки, слова, метки. */
export const BUILDER_LOGIC = {
  desktop: shop(6, "logic-desktop"),
  phone: shop(7, "logic-phone"),
} as const;
/** Магазин без открытого раздела: страница уводит на обзор. */
export const BUILDER_OFF = shop(3, "off");
