import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { privateHeaders } from "@/app/cache-policy";
import { loadGoogleAds } from "@/app/landing/google-ads";
import { rememberWebSource } from "@/app/storefront/source";
import { PLATFORM_SOURCE_SLUG } from "@/core/signup/origin";
import { isLocale } from "@/core/i18n/locale";
import appCss from "../styles.css?url";

/**
 * Иконки платформы (public/): вкладка, поиск (Яндекс берёт 120+ px), экран телефона.
 * Витрина магазина и админка ставят свои манифест и иконки (core/storefront/share,
 * routes/admin): у них первыми должны стоять их ссылки, а лягушку витрине не показываем.
 */
const PLATFORM_ICON_LINKS = [
  { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
  { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png" },
  { rel: "icon", type: "image/png", sizes: "192x192", href: "/icon-192.png" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
  { rel: "manifest", href: "/site.webmanifest" },
];
const OWN_ICONS = /^\/(s\/\$slug|admin)(\/|$)/;

export const Route = createRootRoute({
  // Без явной политики страница не кешируется (app/cache-policy); общие страницы её переопределяют.
  headers: privateHeaders,
  head: ({ matches }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "FrogFlow" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      ...(matches.some((m) => OWN_ICONS.test(m.routeId)) ? [] : PLATFORM_ICON_LINKS),
    ],
  }),
  shellComponent: Shell,
  component: () => <Outlet />,
  notFoundComponent: () => (
    <main className="mx-auto max-w-md p-8 text-center">
      <h1 className="text-5xl font-bold">404</h1>
      <p className="mt-3 text-sm text-neutral-500">Такой страницы нет.</p>
      <a href="/" className="btn-primary mt-6 inline-flex">
        На главную FrogFlow
      </a>
    </main>
  ),
});

/**
 * Язык страницы уже в ответе сервера: поисковики читают `lang` до скриптов.
 * `?lang=` — только у главной и страниц ниш; остальные страницы ставят язык
 * сами в браузере (витрина, админка).
 */
function useServerLang(): string {
  return useRouterState({
    select: (s) => {
      const loc = s.resolvedLocation ?? s.location;
      const { pathname, search } = loc;
      const lang = (search as { lang?: unknown }).lang;
      const localized =
        pathname === "/" ||
        pathname === "/signup" ||
        pathname.startsWith("/for/") ||
        pathname === "/blog" ||
        pathname.startsWith("/blog/") ||
        pathname.startsWith("/cases/") ||
        pathname.startsWith("/legal/") ||
        pathname === "/market" ||
        pathname.startsWith("/market/");
      return localized && isLocale(lang) ? lang : "ru";
    },
  });
}

function isPlatformPublicPath(pathname: string): boolean {
  return (
    !pathname.startsWith("/admin") &&
    !pathname.startsWith("/operator") &&
    !pathname.startsWith("/s/") &&
    !pathname.startsWith("/api/")
  );
}

function Shell({ children }: { children: ReactNode }) {
  const lang = useServerLang();
  const pathname = useRouterState({
    select: (s) => (s.resolvedLocation ?? s.location).pathname,
  });
  // На всех публичных страницах платформы (включая /cases/* и /blog/*) сразу
  // сохраняем gclid/utm и подключаем gtag + GA4 (если задан VITE_GA4_ID).
  useEffect(() => {
    if (!isPlatformPublicPath(pathname)) return;
    rememberWebSource(PLATFORM_SOURCE_SLUG, window.location.search);
    loadGoogleAds();
  }, [pathname]);
  return (
    <html lang={lang}>
      <head>
        <HeadContent />
      </head>
      <body className="min-h-screen bg-white text-neutral-900 antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
