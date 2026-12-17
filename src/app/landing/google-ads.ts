/**
 * Тег Google Рекламы (gtag.js) на страницах, куда ведёт реклама платформы:
 * главная, страницы ниш и регистрация. Панели, витрины магазинов и блог тег
 * не получают: там чужие покупатели, а не реклама FrogFlow.
 *
 * Тег грузится в браузере после отрисовки (useEffect), а не в <head> сервера:
 * при переходе внутри приложения (главная → регистрация) скрипт из <head>
 * второй раз не выполнится, а так тег ставится ровно один раз за визит.
 * Конверсия «регистрация» уходит один раз и только после успешного ответа
 * сервера (routes/signup.tsx).
 */

export const GOOGLE_ADS_ID = "AW-18639828525";
/** Действие-конверсия «Регистрация» из кабинета Google Рекламы. */
export const SIGNUP_CONVERSION = `${GOOGLE_ADS_ID}/T73YCJWKms4dEK3slLhF`;
export const GTAG_SRC = `https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}`;
/** Дольше конверсию не ждём: продавец уходит в админку, даже если тег заблокирован. */
export const CONVERSION_WAIT_MS = 1500;

type Gtag = (...args: unknown[]) => void;
/** То, что модулю нужно от `window` (в тестах — подставной объект). */
export type AdsWindow = {
  dataLayer?: unknown[];
  gtag?: Gtag;
  __ffAdsLoaded?: boolean;
  __ffSignupReported?: boolean;
  document: {
    createElement(tag: "script"): { async: boolean; src: string };
    head: { appendChild(node: unknown): unknown };
  };
};

function browserWindow(): AdsWindow | null {
  return typeof window === "undefined" ? null : (window as unknown as AdsWindow);
}

/** Ставит gtag.js и `config` один раз за визит. Без браузера — ничего. */
export function loadGoogleAds(w: AdsWindow | null = browserWindow()): void {
  if (!w || w.__ffAdsLoaded) return;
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
  const script = w.document.createElement("script");
  script.async = true;
  script.src = GTAG_SRC;
  w.document.head.appendChild(script);
}

/**
 * Конверсия «регистрация»: один раз за визит. Ждёт подтверждения от тега, но
 * не дольше CONVERSION_WAIT_MS и никогда не бросает ошибку — регистрация уже
 * прошла, реклама не должна её задерживать или ронять.
 */
export function reportSignupConversion(
  w: AdsWindow | null = browserWindow(),
  waitMs = CONVERSION_WAIT_MS,
): Promise<void> {
  if (!w || w.__ffSignupReported) return Promise.resolve();
  w.__ffSignupReported = true;
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, waitMs);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    try {
      loadGoogleAds(w);
      w.gtag?.("event", "conversion", { send_to: SIGNUP_CONVERSION, event_callback: done });
    } catch {
      done();
    }
  });
}
