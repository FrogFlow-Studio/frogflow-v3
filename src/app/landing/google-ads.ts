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
  w.gtag("config", GOOGLE_ADS_ID);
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
};

/**
 * Конверсия «регистрация»: один раз за визит, с `transaction_id` для дедупликации.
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
