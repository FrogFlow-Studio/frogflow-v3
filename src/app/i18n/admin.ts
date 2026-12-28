/**
 * Словарь админки продавца: русский — источник, kk/en/uz — переводы с
 * откатом на русский по ключу. Каждый язык собран в отдельный файл
 * (`admin-dict-{ru,kk,en,uz}.ts`), чтобы браузер не качал 2 МБ всех четырёх
 * языков сразу: русский идёт с панелью, а kk/en/uz подгружаются через
 * `loadAdminLocale(locale)` по мере надобности.
 */
import type { Locale } from "@/core/i18n/locale";
import { ru, type AdminKey, type Dict } from "./admin-dict-ru";

export type { AdminKey };
export type AdminT = (key: AdminKey, vars?: Record<string, string | number>) => string;

export const ADMIN_DICTS: Record<Locale, Dict> = { ru, kk: {}, en: {}, uz: {} };
const loaded = new Set<Locale>(["ru"]);
const pending = new Map<Locale, Promise<void>>();

const LOADERS: Record<Exclude<Locale, "ru">, () => Promise<{ default: Dict }>> = {
  kk: () => import("./admin-dict-kk"),
  en: () => import("./admin-dict-en"),
  uz: () => import("./admin-dict-uz"),
};

/** Загружает словарь нужного языка в браузере; повторные вызовы бесплатны. */
export async function loadAdminLocale(locale: Locale): Promise<void> {
  if (locale === "ru" || loaded.has(locale)) return;
  let p = pending.get(locale);
  if (!p) {
    p = LOADERS[locale]()
      .then((m) => {
        ADMIN_DICTS[locale] = m.default;
        loaded.add(locale);
      })
      .finally(() => pending.delete(locale));
    pending.set(locale, p);
  }
  return p;
}

// На сервере (SSR, серверные функции, тесты) все 4 словаря доступны синхронно.
// В браузерной сборке Vite вырезает эту ветку (import.meta.env.SSR === false),
// оставляя kk/en/uz в отдельных ленивых чанках.
if (import.meta.env.SSR) {
  await Promise.all([loadAdminLocale("kk"), loadAdminLocale("en"), loadAdminLocale("uz")]);
}

/** Есть ли ключ в словаре админки — для ключей, пришедших извне (UserError). */
export function isAdminKey(key: string): key is AdminKey {
  return Object.hasOwn(ru, key);
}

/** Переводчик для языка: ключ → строка с подстановкой `{name}`; нет перевода — русский. */
export function adminT(locale: Locale): AdminT {
  const dict = ADMIN_DICTS[locale] ?? ru;
  return (key, vars) => {
    let s = dict[key] ?? ru[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
}

/** Код для Intl: даты и числа в формате языка панели. */
/** Перенесено в `@/core/i18n/locale`, чтобы витрина не тянула словарь админки. */
export { intlLocale } from "@/core/i18n/locale";

/** Название языка на нём самом — для переключателя. */
export const ADMIN_LOCALE_LABELS: Record<Locale, string> = {
  ru: "Русский",
  kk: "Қазақша",
  en: "English",
  uz: "Oʻzbekcha",
};
