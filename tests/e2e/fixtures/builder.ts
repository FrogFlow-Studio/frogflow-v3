/** Конструктор «Свой бот» (seed/builder.ts, builder.spec.ts): свой магазин у каждого проекта Playwright. */
const shop = (n: number | string, project: string) => ({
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
/** С пустого листа собирается анкета из десяти вопросов. */
export const BUILDER_FORM = {
  desktop: shop(8, "form-desktop"),
  phone: shop(9, "form-phone"),
} as const;
/** Удобство сборки: двадцать шагов, отмена, копии, карта, проверочная ссылка. */
export const BUILDER_COMFORT = {
  desktop: shop("b", "comfort-desktop"),
  phone: shop("c", "comfort-phone"),
} as const;
/** Запущенный бот: гость стоит на анкете, страница открывается внутри чата. */
export const BUILDER_LIVE = shop("a", "live");
export const BUILDER_LIVE_TOKEN = "700000970:E2E-builder-live-token";
export const BUILDER_GUEST = 500000990;
/** Магазин без открытого раздела: страница уводит на обзор. */
export const BUILDER_OFF = shop(3, "off");
/** Запущенный бот с клиентами, перепиской и метками (builder-clients.spec.ts). */
export const BUILDER_CLIENTS = {
  desktop: shop("d", "clients-desktop"),
  phone: shop("e", "clients-phone"),
} as const;
/** Запущенный бот, который продаёт: расчёт, возврат, отчёт по деньгам (builder-pay.spec.ts). */
export const BUILDER_PAY = {
  desktop: { ...shop("f", "pay-desktop"), id: "e2e25120-0000-4000-8000-0000000000f1" },
  phone: { ...shop("f", "pay-phone"), id: "e2e25120-0000-4000-8000-0000000000f2" },
} as const;
/** Запущенный бот, который связывают с сайтом, каналом и группой (builder-links.spec.ts). */
export const BUILDER_LINKS = {
  desktop: { ...shop("f", "links-desktop"), id: "e2e25120-0000-4000-8000-0000000000f3" },
  phone: { ...shop("f", "links-phone"), id: "e2e25120-0000-4000-8000-0000000000f4" },
} as const;
/** Подписка оплачена, на ИИ-балансе есть деньги (builder-ai.spec.ts). */
export const BUILDER_AI = {
  desktop: { ...shop("f", "ai-desktop"), id: "e2e25120-0000-4000-8000-0000000000f5" },
  phone: { ...shop("f", "ai-phone"), id: "e2e25120-0000-4000-8000-0000000000f6" },
} as const;
/** Первая сборка: подсказки, статья, занятое место (builder-first.spec.ts). */
export const BUILDER_FIRST = {
  desktop: { ...shop("f", "first-desktop"), id: "e2e25120-0000-4000-8000-0000000000f7" },
  phone: { ...shop("f", "first-phone"), id: "e2e25120-0000-4000-8000-0000000000f8" },
} as const;
/** Запущенный бот с заявками: доска, правка, файл с заявками (builder-rows.spec.ts). */
export const BUILDER_ROWS = {
  desktop: shop("f", "rows-desktop"),
  phone: { ...shop("f", "rows-phone"), id: "e2e25120-0000-4000-8000-0000000000f0" },
} as const;
