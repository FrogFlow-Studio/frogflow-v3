/**
 * Откуда покупатель пришёл на витрину сайта: utm_source, utm_campaign и ref
 * из первой ссылки. Браузер запоминает их при входе (routes/s.$slug.tsx),
 * при оформлении заказа они ложатся в state.first_source покупателя — туда
 * же, куда бот пишет /start (карточка покупателя, core/customers/card).
 *
 * Значения приходят из адреса, который может прислать кто угодно, поэтому
 * только буквы (и кириллица — кампании Google Рекламы), цифры и `_.-`, пробелы
 * становятся `-`; каждое значение обрезается до 60 знаков, вся строка — до 96.
 */
export const WEB_SOURCE_PREFIX = "site:";
const PART = /^[\p{L}\p{N}_.-]{1,60}$/u;
const MAX = 96;

const clean = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\s+/g, "-").slice(0, 60);
  return PART.test(s) ? s : null;
};

/** `site:google/spring`, `site:ref-anna`; ничего годного — null. */
export function webSource(params: {
  utm_source?: unknown;
  utm_campaign?: unknown;
  ref?: unknown;
}): string | null {
  const source = clean(params.utm_source);
  const campaign = clean(params.utm_campaign);
  const ref = clean(params.ref);
  const parts = [source ? (campaign ? `${source}/${campaign}` : source) : null, ref && `ref-${ref}`]
    .filter(Boolean)
    .join(" ");
  if (!parts) return null;
  return `${WEB_SOURCE_PREFIX}${parts}`.slice(0, MAX);
}

/** Строка из браузера перед записью в базу: только то, что мог собрать webSource. */
export function isWebSource(v: unknown): v is string {
  return typeof v === "string" && v.length <= MAX && /^site:[\p{L}\p{N}_.\-/ ]{1,91}$/u.test(v);
}

/** Ключ в браузере; первая ссылка не перезаписывается следующими. */
export const webSourceStorageKey = (slug: string) => `ff-source:${slug}`;
