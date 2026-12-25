import { isWebSource, webSource } from "@/core/storefront/web-source";

/**
 * Откуда пришёл продавец, зарегистрировавшийся сам: utm и ref первой ссылки
 * на главную (та же строка `site:…`, что у покупателей витрины,
 * core/storefront/web-source) и страница ниши лендинга (`/for/<ниша>`).
 * Пишется в `bots.settings.signup` нового клиента, оператор видит её в
 * карточке клиента. Значения приходят из браузера — принимается только то,
 * что мог собрать сайт.
 */
export const SIGNUP_PAGES = ["cakes", "materials", "courses", "instagram", "kaspi"] as const;
export type SignupPage = (typeof SIGNUP_PAGES)[number];

/**
 * Товар, для которого своей ниши пока нет (одежда, «другое»). Кабинет
 * заводится цифровой нишей без примеров товаров, а оператор по контакту
 * помогает настроить магазин под товар продавца.
 */
export const SIGNUP_GOODS = ["clothing", "other"] as const;
export type SignupGoods = (typeof SIGNUP_GOODS)[number];
/** Пояснение продавца к «другому»: что именно продаёт. */
export const GOODS_NOTE_MAX = 120;

export type SignupOrigin = {
  source?: string;
  page?: SignupPage;
  goods?: SignupGoods;
  goodsNote?: string;
};

/** Ключ источника в браузере: у платформы нет slug, «__» в логине невозможен. */
export const PLATFORM_SOURCE_SLUG = "__platform";

/** Переход по объявлению Google без своих меток: Google сам дописывает к ссылке gclid. */
export const GOOGLE_ADS_SOURCE = "site:google/ads";
const GOOGLE_CLICK_PARAMS = ["gclid", "gbraid", "wbraid"];

/**
 * Источник посетителя сайта платформы: utm и ref важнее, иначе отметка
 * объявления Google. Сам идентификатор клика не сохраняется.
 */
export function platformSource(params: URLSearchParams): string | null {
  const own = webSource({
    utm_source: params.get("utm_source"),
    utm_campaign: params.get("utm_campaign"),
    ref: params.get("ref"),
  });
  return own ?? (GOOGLE_CLICK_PARAMS.some((k) => params.get(k)) ? GOOGLE_ADS_SOURCE : null);
}

export function signupOrigin(input: {
  source?: unknown;
  page?: unknown;
  goods?: unknown;
  goodsNote?: unknown;
}): SignupOrigin | null {
  const out: SignupOrigin = {};
  if (isWebSource(input.source)) out.source = input.source;
  if (typeof input.page === "string" && (SIGNUP_PAGES as readonly string[]).includes(input.page))
    out.page = input.page as SignupPage;
  if (isSignupGoods(input.goods)) {
    out.goods = input.goods;
    const note = typeof input.goodsNote === "string" ? input.goodsNote.trim() : "";
    if (note) out.goodsNote = note.slice(0, GOODS_NOTE_MAX);
  }
  return out.source || out.page || out.goods ? out : null;
}

export function isSignupGoods(v: unknown): v is SignupGoods {
  return typeof v === "string" && (SIGNUP_GOODS as readonly string[]).includes(v);
}

const GOODS_TITLES: Record<SignupGoods, string> = {
  clothing: "одежда, обувь, текстиль",
  other: "другое",
};

/** Для оператора: «товар не из списка: другое — «ремонт телефонов»». */
export function signupGoodsLabel(o: SignupOrigin | null | undefined): string | null {
  if (!o?.goods || !isSignupGoods(o.goods)) return null;
  const note = o.goodsNote?.trim();
  return `${GOODS_TITLES[o.goods]}${note ? ` — «${note}»` : ""}`;
}

const PAGE_TITLES: Record<SignupPage, string> = {
  cakes: "для кондитерских",
  materials: "для учебных материалов",
  courses: "для курсов",
  instagram: "для Instagram Direct",
  kaspi: "для оплаты через Kaspi",
};

/** Подпись для оператора: «метка google/spring · страница «для кондитерских»». */
export function signupOriginLabel(o: SignupOrigin | null | undefined): string | null {
  if (!o) return null;
  const parts: string[] = [];
  if (o.source === GOOGLE_ADS_SOURCE) parts.push("Google Реклама");
  else if (o.source && isWebSource(o.source)) parts.push(`метка ${o.source.slice("site:".length)}`);
  if (o.page && o.page in PAGE_TITLES) parts.push(`страница «${PAGE_TITLES[o.page]}»`);
  const goods = signupGoodsLabel(o);
  if (goods) parts.push(`товар не из списка: ${goods}`);
  return parts.length ? parts.join(" · ") : null;
}
