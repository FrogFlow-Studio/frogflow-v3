import { isWebSource, webSource } from "@/core/storefront/web-source";

/**
 * Откуда пришёл продавец, зарегистрировавшийся сам: utm и ref первой ссылки
 * на главную (та же строка `site:…`, что у покупателей витрины,
 * core/storefront/web-source) и страница ниши лендинга (`/for/<ниша>`).
 * Пишется в `bots.settings.signup` нового клиента, оператор видит её в
 * карточке клиента. Значения приходят из браузера — принимается только то,
 * что мог собрать сайт.
 */
export const SIGNUP_PAGES = [
  "cakes",
  "flowers",
  "materials",
  "courses",
  "instagram",
  "whatsapp",
  "ai-consultant",
  "kaspi",
  "builder",
] as const;
export type SignupPage = (typeof SIGNUP_PAGES)[number];

export type SignupOrigin = {
  source?: string;
  page?: SignupPage;
  /** Идентификаторы кликов Google Ads / Яндекс / Meta для офлайн-конверсий и сквозной аналитики. */
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  yclid?: string;
  fbclid?: string;
  utm_medium?: string;
  utm_term?: string;
  utm_content?: string;
  landing?: string;
};

/** Ключ источника в браузере: у платформы нет slug, «__» в логине невозможен. */
export const PLATFORM_SOURCE_SLUG = "__platform";

/** Переход по объявлению Google без своих меток: Google сам дописывает к ссылке gclid. */
export const GOOGLE_ADS_SOURCE = "site:google/ads";
const GOOGLE_CLICK_PARAMS = ["gclid", "gbraid", "wbraid"];

const CLICK_ID_RE = /^[A-Za-z0-9_.-]{4,140}$/;
const UTM_EXTRA_RE = /^[\p{L}\p{N}_.\- /+]{1,120}$/u;
const LANDING_RE = /^\/[A-Za-z0-9/_-]{0,80}$/;

const cleanClickId = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  return CLICK_ID_RE.test(s) ? s : undefined;
};

const cleanUtmExtra = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.trim().replace(/\s+/g, " ");
  return UTM_EXTRA_RE.test(s) ? s : undefined;
};

const cleanLanding = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  return LANDING_RE.test(s) ? s : undefined;
};

/**
 * Источник посетителя сайта платформы: utm и ref важнее, иначе отметка
 * объявления Google.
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
  gclid?: unknown;
  gbraid?: unknown;
  wbraid?: unknown;
  yclid?: unknown;
  fbclid?: unknown;
  utm_medium?: unknown;
  utm_term?: unknown;
  utm_content?: unknown;
  landing?: unknown;
}): SignupOrigin | null {
  const out: SignupOrigin = {};
  if (isWebSource(input.source)) out.source = input.source;
  if (typeof input.page === "string" && (SIGNUP_PAGES as readonly string[]).includes(input.page))
    out.page = input.page as SignupPage;
  const gclid = cleanClickId(input.gclid);
  const gbraid = cleanClickId(input.gbraid);
  const wbraid = cleanClickId(input.wbraid);
  const yclid = cleanClickId(input.yclid);
  const fbclid = cleanClickId(input.fbclid);
  const utm_medium = cleanUtmExtra(input.utm_medium);
  const utm_term = cleanUtmExtra(input.utm_term);
  const utm_content = cleanUtmExtra(input.utm_content);
  const landing = cleanLanding(input.landing);
  if (gclid) out.gclid = gclid;
  if (gbraid) out.gbraid = gbraid;
  if (wbraid) out.wbraid = wbraid;
  if (yclid) out.yclid = yclid;
  if (fbclid) out.fbclid = fbclid;
  if (utm_medium) out.utm_medium = utm_medium;
  if (utm_term) out.utm_term = utm_term;
  if (utm_content) out.utm_content = utm_content;
  if (landing) out.landing = landing;
  if (!out.source && (gclid || gbraid || wbraid)) out.source = GOOGLE_ADS_SOURCE;
  return Object.keys(out).length ? out : null;
}

const PAGE_TITLES: Record<SignupPage, string> = {
  cakes: "для кондитерских",
  flowers: "для цветочных магазинов",
  materials: "для учебных материалов",
  courses: "для курсов",
  instagram: "для Instagram Direct",
  whatsapp: "для продаж в WhatsApp",
  "ai-consultant": "для ИИ-консультанта",
  kaspi: "для оплаты через Kaspi",
  builder: "конструктор ботов",
};

/** Подпись для оператора: «метка google/spring · страница «для кондитерских»». */
export function signupOriginLabel(o: SignupOrigin | null | undefined): string | null {
  if (!o) return null;
  const parts: string[] = [];
  if (o.source === GOOGLE_ADS_SOURCE) parts.push("Google Реклама");
  else if (o.source && isWebSource(o.source)) parts.push(`метка ${o.source.slice("site:".length)}`);
  if (o.page && o.page in PAGE_TITLES) parts.push(`страница «${PAGE_TITLES[o.page]}»`);
  return parts.length ? parts.join(" · ") : null;
}
