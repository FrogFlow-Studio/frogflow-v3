/**
 * Тег Google Рекламы (gtag.js) + опциональный GA4 (`VITE_GA4_ID`) на публичных
 * страницах платформы (главная, ниши `/for/*`, блог, кейсы, `/signup`).
 * Панели, витрины магазинов (`/s/*`) и оператор тег не получают.
 *
 * На localhost и preview-доменах (`*.vercel.app`) тег не стреляет, чтобы
 * тестовые регистрации не портили обучение Smart Bidding.
 */

export const GOOGLE_ADS_ID = "AW-18639828525";
/** Действие-конверсия «Регистрация» из кабинета Google Рекламы. */
export const SIGNUP_CONVERSION = `${GOOGLE_ADS_ID}/T73YCJWKms4dEK3slLhF`;
export const GTAG_SRC = `https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}`;
/** Дольше конверсию не ждём: продавец уходит в админку, даже если тег заблокирован. */
export const CONVERSION_WAIT_MS = 1500;

const GA4_ID = (
  import.meta as { env?: Record<string, string | undefined> }
).env?.VITE_GA4_ID?.trim();

type Gtag = (...args: unknown[]) => void;
/** То, что модулю нужно от `window` (в тестах — подставной объект). */
export type AdsWindow = {
  dataLayer?: unknown[];
  gtag?: Gtag;
  __ffAdsLoaded?: boolean;
  __ffSignupReported?: boolean;
  location?: { hostname?: string };
  document: {
    createElement(tag: "script"): { async: boolean; src: string };
    head: { appendChild(node: unknown): unknown };
  };
};

function browserWindow(): AdsWindow | null {
  return typeof window === "undefined" ? null : (window as unknown as AdsWindow);
}

/** В браузере стреляем только на боевом домене (в юнит-тестах `location` не задан — пропускаем). */
function allowedHost(w: AdsWindow): boolean {
  const host = w.location?.hostname?.toLowerCase();
  if (!host) return true;
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".vercel.app")) return false;
  return true;
}

/** Встроенный сниппет для <head> публичных страниц: грузит gtag до гидрации, пропуская dev/preview. */
export function googleAdsHeadScript(): string {
  const ga4Cfg =
    GA4_ID && /^G-[A-Z0-9]+$/i.test(GA4_ID)
      ? `gtag("config",${JSON.stringify(GA4_ID)},{send_page_view:true});`
      : "";
  return `(function(){var h=(location.hostname||"").toLowerCase();if(!h||h==="localhost"||h==="127.0.0.1"||h.endsWith(".vercel.app")||window.__ffAdsLoaded)return;window.__ffAdsLoaded=true;window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments)};gtag("js",new Date());gtag("config",${JSON.stringify(GOOGLE_ADS_ID)},{allow_enhanced_conversions:true});${ga4Cfg}var s=document.createElement("script");s.async=true;s.src=${JSON.stringify(GTAG_SRC)};document.head.appendChild(s);})();`;
}

/** Ставит gtag.js и `config` (Google Ads + GA4 при наличии VITE_GA4_ID) один раз за визит. */
export function loadGoogleAds(w: AdsWindow | null = browserWindow()): void {
  if (!w || w.__ffAdsLoaded || !allowedHost(w)) return;
  w.__ffAdsLoaded = true;
  const layer = (w.dataLayer = w.dataLayer ?? []);
  // gtag.js разбирает очередь только из объектов `arguments`, не из массивов.
  w.gtag =
    w.gtag ??
    function gtag() {
      // eslint-disable-next-line prefer-rest-params
      layer.push(arguments);
    };
  w.gtag("js", new Date());
  w.gtag("config", GOOGLE_ADS_ID, { allow_enhanced_conversions: true });
  if (GA4_ID && /^G-[A-Z0-9]+$/i.test(GA4_ID)) {
    w.gtag("config", GA4_ID, { send_page_view: true });
  }
  const script = w.document.createElement("script");
  script.async = true;
  script.src = GTAG_SRC;
  w.document.head.appendChild(script);
}

/** Событие воронки (GA4 / Google Ads micro-conversion): не бросает ошибок. */
export function trackEvent(
  name: string,
  params?: Record<string, string | number | boolean | undefined>,
  w: AdsWindow | null = browserWindow(),
): void {
  if (!w || !allowedHost(w)) return;
  try {
    loadGoogleAds(w);
    w.gtag?.("event", name, params ?? {});
  } catch {
    /* ignore */
  }
}

export type SignupConversionMeta = {
  transactionId?: string;
  value?: number;
  currency?: string;
  /** Контакт из формы (email или телефон) для Enhanced Conversions — gtag хеширует его сам. */
  contact?: string;
};

/** Извлекает email или телефон E.164 из поля «Контакт» для Enhanced Conversions. */
function enhancedUserData(raw?: string): Record<string, string> | null {
  const s = raw?.trim();
  if (!s) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return { email: s.toLowerCase() };
  const digits = s.replace(/\D/g, "");
  if (digits.length >= 10 && digits.length <= 15) {
    // Номера КЗ/РФ часто вводят через 87... — приводим к +77...
    const e164 =
      digits.length === 11 && digits.startsWith("8") ? `+7${digits.slice(1)}` : `+${digits}`;
    return { phone_number: e164 };
  }
  return null;
}

/**
 * Конверсия «регистрация»: один раз за визит, с `transaction_id` для дедупликации
 * и Enhanced Conversions (email / телефон, если указан).
 * Ждёт подтверждения от тега, но не дольше CONVERSION_WAIT_MS и никогда не бросает ошибку.
 */
export function reportSignupConversion(
  w: AdsWindow | null = browserWindow(),
  waitMs = CONVERSION_WAIT_MS,
  meta?: SignupConversionMeta,
): Promise<void> {
  if (!w || w.__ffSignupReported || !allowedHost(w)) return Promise.resolve();
  w.__ffSignupReported = true;
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, waitMs);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    try {
      loadGoogleAds(w);
      const userData = enhancedUserData(meta?.contact);
      if (userData) w.gtag?.("set", "user_data", userData);
      if (GA4_ID) {
        w.gtag?.("event", "sign_up", {
          method: "web",
          ...(meta?.transactionId ? { transaction_id: meta.transactionId } : {}),
          ...(meta?.value != null ? { value: meta.value, currency: meta.currency ?? "KZT" } : {}),
        });
      }
      w.gtag?.("event", "conversion", {
        send_to: SIGNUP_CONVERSION,
        ...(meta?.transactionId ? { transaction_id: meta.transactionId } : {}),
        ...(meta?.value != null ? { value: meta.value, currency: meta.currency ?? "KZT" } : {}),
        event_callback: done,
      });
    } catch {
      done();
    }
  });
}
