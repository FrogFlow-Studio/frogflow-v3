import type { SellerLang } from "./screens";
import { BUYERS } from "./panel-texts/buyers";
import { CASES } from "./panel-texts/cases";
import { CATALOG } from "./panel-texts/catalog";
import { COMMON } from "./panel-texts/common";
import { GIVEAWAYS } from "./panel-texts/giveaways";
import { REVIEWS } from "./panel-texts/reviews";
import { TICKETS } from "./panel-texts/tickets";
import { GROWTH } from "./panel-texts/growth";
import { MONEY } from "./panel-texts/money";
import { ORDERS } from "./panel-texts/orders";
import { OFFERS } from "./panel-texts/offers";
import { DOCS } from "./panel-texts/docs";
import { PIPELINE } from "./panel-texts/pipeline";
import { PROMOS } from "./panel-texts/promos";
import { SELLER } from "./panel-texts/seller";
import { TALKS } from "./panel-texts/talks";
import { TODAY } from "./panel-texts/today";

/**
 * Строки панели продавца v4 на 4 языках (CLAUDE.md), по страницам — файлы в
 * `panel-texts/` (разбор 22.15): переводчик правит страницу, а не 1 500 строк
 * разом. Строка нескольких страниц — в `common.ts`. Тест: заполнены, kk/uz ≠ en,
 * один ключ — в одном файле.
 */
export const PANEL_PAGES = {
  common: COMMON,
  today: TODAY,
  cases: CASES,
  orders: ORDERS,
  catalog: CATALOG,
  giveaways: GIVEAWAYS,
  reviews: REVIEWS,
  tickets: TICKETS,
  pipeline: PIPELINE,
  offers: OFFERS,
  docs: DOCS,
  seller: SELLER,
  talks: TALKS,
  money: MONEY,
  promos: PROMOS,
  buyers: BUYERS,
  growth: GROWTH,
} as const;

export const PANEL_TEXTS = {
  ...COMMON,
  ...TODAY,
  ...CASES,
  ...ORDERS,
  ...CATALOG,
  ...GIVEAWAYS,
  ...REVIEWS,
  ...TICKETS,
  ...PIPELINE,
  ...OFFERS,
  ...DOCS,
  ...SELLER,
  ...TALKS,
  ...MONEY,
  ...PROMOS,
  ...BUYERS,
  ...GROWTH,
} satisfies Record<string, Record<SellerLang, string>>;

export type PanelKey = keyof typeof PANEL_TEXTS;
export const panelT = (lang: SellerLang) => (k: PanelKey) => PANEL_TEXTS[k][lang];
