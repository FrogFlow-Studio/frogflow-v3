import {
  PLATFORM_SOURCE_SLUG,
  platformSource,
  signupOrigin,
  type SignupOrigin,
} from "@/core/signup/origin";
import { isWebSource, webSource, webSourceStorageKey } from "@/core/storefront/web-source";

const PLATFORM_ATTR_KEY = "ff-ads-attr:v1";
const ATTR_TTL_MS = 90 * 86_400_000;

/**
 * Источник покупателя в браузере (core/storefront/web-source): для витрин
 * запоминается первая ссылка; для сайта платформы (Google Ads / органика)
 * действует 90-дневное окно last-non-direct с сохранением gclid/gbraid/wbraid/utm_*.
 */
export function rememberWebSource(slug: string, search: string): void {
  try {
    const key = webSourceStorageKey(slug);
    const p = new URLSearchParams(search);
    if (slug === PLATFORM_SOURCE_SLUG) {
      const src = platformSource(p);
      const attr = signupOrigin({
        source: src ?? undefined,
        gclid: p.get("gclid") ?? undefined,
        gbraid: p.get("gbraid") ?? undefined,
        wbraid: p.get("wbraid") ?? undefined,
        yclid: p.get("yclid") ?? undefined,
        fbclid: p.get("fbclid") ?? undefined,
        utm_medium: p.get("utm_medium") ?? undefined,
        utm_term: p.get("utm_term") ?? undefined,
        utm_content: p.get("utm_content") ?? undefined,
        landing: typeof window !== "undefined" ? window.location.pathname : undefined,
      });
      if (src) localStorage.setItem(key, src);
      if (
        attr &&
        (attr.source || attr.gclid || attr.gbraid || attr.wbraid || attr.yclid || attr.fbclid)
      ) {
        localStorage.setItem(PLATFORM_ATTR_KEY, JSON.stringify({ ...attr, ts: Date.now() }));
      }
      return;
    }
    if (localStorage.getItem(key)) return;
    const src = webSource({
      utm_source: p.get("utm_source") ?? undefined,
      utm_campaign: p.get("utm_campaign") ?? undefined,
      ref: p.get("ref") ?? undefined,
    });
    if (src) localStorage.setItem(key, src);
  } catch {
    /* хранилище закрыто — без источника */
  }
}

export function readWebSource(slug: string): string | undefined {
  try {
    const v = localStorage.getItem(webSourceStorageKey(slug));
    return isWebSource(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Полная рекламная атрибуция платформы (gclid/utm/landing) с 90-дневным окном. */
export function readPlatformAttribution(): SignupOrigin | undefined {
  try {
    const raw = localStorage.getItem(PLATFORM_ATTR_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.ts === "number" && Date.now() - parsed.ts > ATTR_TTL_MS) {
      localStorage.removeItem(PLATFORM_ATTR_KEY);
      return undefined;
    }
    return signupOrigin(parsed) ?? undefined;
  } catch {
    return undefined;
  }
}
