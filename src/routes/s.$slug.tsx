import type React from "react";
import { useEffect, useState } from "react";
import { rememberWebSource } from "@/app/storefront/source";
import { sendVisit, trackVisit } from "@/app/storefront/visit-track";
import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { storeInfoFn } from "@/app/storefront/storefront.functions";
import { storeShareFn } from "@/app/storefront/share.functions";
import { shopLinks, shopMeta } from "@/core/storefront/share";
import { CartProvider, useCart, useTelegramWebApp } from "@/app/storefront/cart";
import { SAVE_LAUNCH_PARAMS_SCRIPT } from "@/app/storefront/tg-init-data";
import { FavoritesProvider, useFavorites } from "@/app/storefront/favorites";
import { MarketBand } from "@/app/storefront/market-band";
import { TelegramBackButton } from "@/app/storefront/telegram-back";
import { InstallPrompt } from "@/app/storefront/install";
import { StorefrontLocaleProvider, useStorefrontLocale } from "@/app/storefront/locale";
import { ThemeToggle } from "@/app/ui";
import { activeTab, miniAppTabs, type MiniAppTab } from "@/core/storefront/tabs";
import { themeClass } from "@/core/storefront/design";
import { showMobileCartBar } from "@/core/storefront/mobile";
import { formatMoneyUi } from "@/core/money/money";
import { StoreMissing } from "@/app/storefront/missing";

/** Заголовок вкладки, пока данных магазина нет (как `meta.shop` в словаре витрины). */
const SHOP_TITLE: Record<string, string> = { ru: "Магазин", kk: "Дүкен", en: "Shop", uz: "Do‘kon" };

export const Route = createFileRoute("/s/$slug")({
  loader: async ({ params }) => {
    const [info, share] = await Promise.all([
      storeInfoFn({ data: { slug: params.slug } }),
      storeShareFn({ data: { slug: params.slug } }),
    ]);
    // Нет фото товаров для превью ссылки — аватар бота, а не пустая карточка.
    return { ...info, share: { ...share, cover: share.cover ?? info.logo } };
  },
  head: ({ loaderData }) => {
    // Без словаря витрины: заголовок `head` идёт в общий код всех страниц сайта.
    const fallback = SHOP_TITLE[loaderData?.locale ?? "ru"] ?? SHOP_TITLE.ru;
    return {
      meta: loaderData
        ? shopMeta({
            slug: loaderData.slug,
            name: loaderData.name,
            tagline: loaderData.tagline,
            accent: loaderData.accent,
            origin: loaderData.share.origin,
            cover: loaderData.share.cover,
          })
        : [{ title: fallback }],
      links: loaderData ? shopLinks(loaderData.slug, loaderData.share.installable) : [],
      // SDK Telegram — async: в обычном браузере витрина не ждёт telegram.org (аудит 28.12).
      // Параметры запуска до SDK сохраняет встроенный скрипт, хук ждёт SDK (useTelegramWebApp).
      scripts: [
        { children: SAVE_LAUNCH_PARAMS_SCRIPT },
        { src: "https://telegram.org/js/telegram-web-app.js", async: true },
      ],
    };
  },
  component: StoreLayout,
  notFoundComponent: StoreMissing,
});

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "🛍"
  );
}

/** Аватар бота из Telegram; нет фото или не загрузилось — кружок с буквами. */
function ShopAvatar({ name, logo }: { name: string; logo: string | null }) {
  const [broken, setBroken] = useState(false);
  if (logo && !broken)
    return (
      <img
        src={`${logo}?w=320`}
        alt=""
        width={40}
        height={40}
        className="h-10 w-10 shrink-0 rounded-full border border-line object-cover"
        onError={() => setBroken(true)}
        data-testid="shop-avatar"
      />
    );
  return (
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-fg">
      {initials(name)}
    </span>
  );
}

function StoreLayout() {
  const shop = Route.useLoaderData();
  // Откуда пришёл покупатель (utm, ref) — запоминается при первом входе.
  useEffect(() => rememberWebSource(shop.slug, window.location.search), [shop.slug]);
  // Счётчик визитов (У1): раз за сессию, без cookie и личных данных.
  useEffect(() => {
    try {
      trackVisit(
        shop.slug,
        window.location.search,
        document.referrer,
        window.sessionStorage,
        sendVisit(shop.slug),
      );
    } catch {
      /* sessionStorage закрыт — визит не считаем */
    }
  }, [shop.slug]);
  return (
    <StorefrontLocaleProvider slug={shop.slug} initial={shop.locale} langFilter={shop.langFilter}>
      <CartProvider slug={shop.slug}>
        <FavoritesProvider slug={shop.slug}>
          <StoreFrame />
        </FavoritesProvider>
      </CartProvider>
    </StorefrontLocaleProvider>
  );
}

function StoreFrame() {
  const shop = Route.useLoaderData();
  const { t } = useStorefrontLocale();
  const themeLabels = { light: t("theme.light"), dark: t("theme.dark") };
  const wa = useTelegramWebApp();
  return (
    <div
      className={`flex min-h-screen flex-col ${themeClass(shop.design.theme)}`}
      style={shop.accent ? ({ "--accent": shop.accent } as React.CSSProperties) : undefined}
    >
      <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link
            to="/s/$slug"
            params={{ slug: shop.slug }}
            className="flex min-w-0 items-center gap-3"
          >
            <ShopAvatar name={shop.name} logo={shop.logo} />
            <span className="min-w-0">
              <span className="block truncate text-base font-semibold">{shop.name}</span>
              {shop.tagline && (
                <span className="hidden truncate text-xs text-muted sm:block">{shop.tagline}</span>
              )}
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden sm:inline-flex">
              <ThemeToggle labels={themeLabels} />
            </span>
            {shop.botUsername && (
              <a
                href={`https://t.me/${shop.botUsername}`}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary hidden sm:inline-flex"
              >
                {t("layout.openTelegram")}
              </a>
            )}
            {shop.giftSale && !wa && (
              <Link
                to="/s/$slug/gift"
                params={{ slug: shop.slug }}
                className="btn-secondary"
                aria-label={t("gift.title")}
              >
                🎁<span className="hidden sm:inline">{t("gift.nav")}</span>
              </Link>
            )}
            {!wa && <FavoritesLink slug={shop.slug} />}
            {/* В Mini App корзина и заказы — в нижних вкладках. */}
            {!wa && <CartButton slug={shop.slug} />}
          </div>
        </div>
      </header>
      {!wa && (
        <MarketBand
          slug={shop.slug}
          name={shop.name}
          tagline={shop.tagline}
          city={shop.marketCity}
          hasAbout={shop.hasAbout}
          onMarket={shop.onMarket}
          trust={shop.trust}
        />
      )}
      {shop.paused && (
        <div className="bg-warn/20 px-4 py-2 text-center text-sm">{t("layout.paused")}</div>
      )}
      <main
        className={`mx-auto w-full max-w-6xl flex-1 px-4 py-6${wa ? " pb-24" : " max-sm:pb-20"}`}
      >
        <Outlet />
        <InstallPrompt slug={shop.slug} enabled={shop.share.installable && !wa} />
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-6 text-xs text-muted">
          {/* Ссылки не ниже 24 px — палец попадает (WCAG 2.5.8, аудит 28.12). */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 [&>a]:inline-flex [&>a]:min-h-6 [&>a]:items-center">
            {shop.hasAbout && (
              <Link to="/s/$slug/about" params={{ slug: shop.slug }}>
                {t("footer.aboutShop")}
              </Link>
            )}
            {shop.legal.offer && (
              <Link to="/s/$slug/legal/$doc" params={{ slug: shop.slug, doc: "offer" }}>
                {t("footer.offer")}
              </Link>
            )}
            {shop.legal.privacy && (
              <Link to="/s/$slug/legal/$doc" params={{ slug: shop.slug, doc: "privacy" }}>
                {t("footer.privacy")}
              </Link>
            )}
            {shop.legal.requisites && (
              <Link to="/s/$slug/legal/$doc" params={{ slug: shop.slug, doc: "requisites" }}>
                {t("footer.requisites")}
              </Link>
            )}
            {shop.legal.about && (
              <Link to="/s/$slug/legal/$doc" params={{ slug: shop.slug, doc: "about" }}>
                {t("footer.about")}
              </Link>
            )}
            {shop.contactLink && (
              <a href={shop.contactLink} target="_blank" rel="noreferrer">
                {t("footer.contact")}
              </a>
            )}
            {shop.botUsername && (
              <a href={`https://t.me/${shop.botUsername}`} target="_blank" rel="noreferrer">
                {t("footer.bot")}
              </a>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="sm:hidden">
              <ThemeToggle labels={themeLabels} />
            </span>
            <Link to="/" className="hover:text-fg">
              {t("footer.poweredBy")}
            </Link>
          </div>
        </div>
      </footer>
      {wa && <TabBar slug={shop.slug} vertical={shop.vertical} />}
      <TelegramBackButton wa={wa} slug={shop.slug} />
      {!wa && <MobileCartBar slug={shop.slug} />}
    </div>
  );
}

const TAB_ICON: Record<MiniAppTab, string> = {
  catalog: "🏠",
  library: "📚",
  orders: "🧾",
  cart: "🛒",
};

/** Нижние вкладки Mini App (только внутри Telegram), как в v1. */
function TabBar({ slug, vertical }: { slug: string; vertical: string }) {
  const { t } = useStorefrontLocale();
  const cart = useCart();
  const location = useRouterState({ select: (s) => s.location });
  const tab = (location.search as { tab?: unknown }).tab;
  const active = activeTab(location.pathname, slug, typeof tab === "string" ? tab : undefined);
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex max-w-md">
        {miniAppTabs(vertical).map((key) => {
          const cls = `relative flex flex-col items-center gap-0.5 py-2 text-xs ${
            active === key ? "text-accent" : "text-muted"
          }`;
          const label = (
            <>
              <span className="text-lg leading-none" aria-hidden>
                {TAB_ICON[key]}
              </span>
              {t(`tabs.${key}`)}
              {key === "cart" && cart.count > 0 && (
                <span className="absolute top-1 right-1/4 rounded-full bg-accent px-1.5 text-[10px] font-semibold text-accent-fg">
                  {cart.count}
                </span>
              )}
            </>
          );
          return (
            <li key={key} className="flex-1">
              {key === "catalog" ? (
                <Link to="/s/$slug" params={{ slug }} className={cls}>
                  {label}
                </Link>
              ) : key === "cart" ? (
                <Link to="/s/$slug/cart" params={{ slug }} className={cls}>
                  {label}
                </Link>
              ) : (
                <Link to="/s/$slug/orders" params={{ slug }} search={{ tab: key }} className={cls}>
                  {label}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Липкая корзина на телефоне: видна, пока в корзине что-то есть и это не сама корзина. */
function MobileCartBar({ slug }: { slug: string }) {
  const cart = useCart();
  const { t } = useStorefrontLocale();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (!showMobileCartBar(pathname, slug, cart.count)) return null;
  return (
    <>
      {/* Место под липкой кнопкой: подвал и последний блок не прячутся под ней. */}
      <div className="h-20 sm:hidden" aria-hidden />
      <Link
        to="/s/$slug/cart"
        params={{ slug }}
        data-testid="mobile-cart-bar"
        className="btn-primary fixed inset-x-3 bottom-3 z-20 flex justify-between pb-[env(safe-area-inset-bottom)] shadow-lg sm:hidden"
      >
        <span>
          🛒 {t("layout.cart")} · {cart.count}
        </span>
        <span>{formatMoneyUi(cart.total, cart.currency)}</span>
      </Link>
    </>
  );
}

function FavoritesLink({ slug }: { slug: string }) {
  const fav = useFavorites();
  const { t } = useStorefrontLocale();
  return (
    <Link
      to="/s/$slug/favorites"
      params={{ slug }}
      className="btn-secondary relative"
      aria-label={t("layout.favorites")}
    >
      ♡<span className="hidden sm:inline">{t("layout.favorites")}</span>
      {fav.ids.length > 0 && (
        <span className="absolute -top-2 -right-2 rounded-full border-2 border-surface bg-fg px-1.5 text-xs font-semibold text-bg">
          {fav.ids.length}
        </span>
      )}
    </Link>
  );
}

function CartButton({ slug }: { slug: string }) {
  const cart = useCart();
  const { t } = useStorefrontLocale();
  return (
    <Link to="/s/$slug/cart" params={{ slug }} className="btn-primary relative">
      🛒 <span className="hidden sm:inline">{t("layout.cart")}</span>
      {cart.count > 0 && (
        <span className="absolute -top-2 -right-2 rounded-full border-2 border-surface bg-fg px-1.5 text-xs font-semibold text-bg">
          {cart.count}
        </span>
      )}
    </Link>
  );
}
