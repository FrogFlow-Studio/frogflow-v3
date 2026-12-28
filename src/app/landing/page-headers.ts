import { PUBLIC_PAGE } from "@/app/cache-policy";

/**
 * Заголовки страниц платформы (главная, ниши, блог, правовые): общий короткий
 * кеш плюс защита — без встраивания в чужой iframe, без угадывания типа,
 * Referer наружу только с адресом сайта. Витрину /s/* не трогаем: Mini App
 * открывается во фрейме Telegram Web.
 */
export const LANDING_HEADERS: Record<string, string> = {
  "Cache-Control": PUBLIC_PAGE,
  "X-Frame-Options": "SAMEORIGIN",
  "Content-Security-Policy": "frame-ancestors 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export const landingHeaders = () => LANDING_HEADERS;
