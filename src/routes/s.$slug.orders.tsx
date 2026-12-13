import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  miniAppOrdersFn,
  miniAppReorderFn,
  miniAppRewardsFn,
  miniAppTicketAppendFn,
  miniAppTicketsFn,
} from "@/app/storefront/storefront.functions";
import { useTelegramWebApp } from "@/app/storefront/cart";
import { webMyOrdersFn, webMyReorderFn, webMyRewardsFn } from "@/app/storefront/tg-login.functions";
import { TgLoginBox, useTgLogin } from "@/app/storefront/tg-login";
import { MyRewardsBox } from "@/app/storefront/my-rewards";
import { MyAddressesBox } from "@/app/storefront/my-addresses";
import { MyTicketsBox } from "@/app/storefront/my-tickets";
import { ReorderButton } from "@/app/storefront/reorder";
import { useStorefrontLocale } from "@/app/storefront/locale";
import { formatMoneyUi } from "@/core/money/money";
import { Empty, ErrorBox } from "@/app/ui";
import { intlLocale } from "@/app/i18n/admin";
import { ordersView } from "@/core/storefront/tabs";
import { StorePageMissing } from "@/app/storefront/missing";

export const Route = createFileRoute("/s/$slug/orders")({
  validateSearch: (s: Record<string, unknown>): { tab?: "library" | "orders" } => {
    const v = ordersView(s.tab);
    return v === "all" ? {} : { tab: v };
  },
  component: OrdersPage,
  notFoundComponent: StorePageMissing,
});

type Data = Awaited<ReturnType<typeof miniAppOrdersFn>>;

/**
 * Мои заказы и библиотека выданных материалов: внутри Telegram — по initData
 * Mini App, на сайте — после входа через Telegram (если он включён у магазина).
 */
function OrdersPage() {
  const { slug } = Route.useParams();
  const view = ordersView(Route.useSearch().tab);
  const showOrders = view !== "library";
  const showLibrary = view !== "orders";
  const { t, locale } = useStorefrontLocale();
  const wa = useTelegramWebApp();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setChecked(true), 300);
    return () => clearTimeout(timer);
  }, []);
  const [loadingMore, setLoadingMore] = useState(false);
  const manyLangs =
    Boolean(data?.libraryLangs) && new Set(data?.library.map((f) => f.lang)).size > 1;
  const login = useTgLogin(slug);
  const webIn = !wa && Boolean(login.state?.me);
  const fetchOrders = (libraryOffset?: number): Promise<Data | null> =>
    wa
      ? miniAppOrdersFn({ data: { slug, initData: wa.initData, libraryOffset } })
      : webMyOrdersFn({ data: { slug, libraryOffset } });
  useEffect(() => {
    if (!wa && !webIn) return;
    fetchOrders().then(setData, setError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wa, webIn, slug]);
  // Библиотека листается страницами: у постоянного покупателя вся история за
  // раз не соберётся (водяной знак и подпись ссылки на каждый файл).
  const loadMore = () => {
    if ((!wa && !webIn) || !data?.libraryNext) return;
    setLoadingMore(true);
    fetchOrders(data.libraryNext)
      .then(
        (next) =>
          next &&
          setData((cur) =>
            cur
              ? {
                  ...cur,
                  library: [...cur.library, ...next.library],
                  libraryNext: next.libraryNext,
                }
              : next,
          ),
        setError,
      )
      .finally(() => setLoadingMore(false));
  };
  if (!wa && !webIn) {
    if (!checked || login.state === null) return null;
    if (login.state.available)
      return (
        <div className="mx-auto max-w-xl space-y-3">
          <h1 className="text-xl font-semibold">{t("orders.title")}</h1>
          <p className="text-sm text-muted">{t("orders.loginToSee")}</p>
          <TgLoginBox login={login} hint={false} />
        </div>
      );
    return (
      <Empty>
        {t("orders.onlyTelegram")}{" "}
        <Link to="/s/$slug" params={{ slug }} className="text-accent hover:underline">
          {t("cart.toCatalog")}
        </Link>
      </Empty>
    );
  }
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-xl font-semibold">
        {t(view === "library" ? "orders.library" : "orders.title")}
      </h1>
      {webIn && <TgLoginBox login={login} />}
      <ErrorBox error={error} />
      {showOrders && (
        <MyRewardsBox
          load={() =>
            wa
              ? miniAppRewardsFn({ data: { slug, initData: wa.initData } })
              : webMyRewardsFn({ data: { slug } })
          }
        />
      )}
      {/* Сохранённые адреса (К5): для подтверждённого входа на сайте; в Mini App адрес берётся из бота. */}
      {showOrders && webIn && <MyAddressesBox slug={slug} />}
      {/* «Поддержка» — только внутри Telegram: обращения открываются по подписанному initData. */}
      {showOrders && wa && (
        <MyTicketsBox
          load={() => miniAppTicketsFn({ data: { slug, initData: wa.initData } })}
          append={(text) => miniAppTicketAppendFn({ data: { slug, initData: wa.initData, text } })}
        />
      )}
      {showOrders && data && data.orders.length === 0 && <Empty>{t("orders.empty")}</Empty>}
      {showOrders && data && data.orders.length > 0 && (
        <ul className="divide-y divide-line rounded-md border border-line">
          {data.orders.map((o) => (
            <li key={o.id} className="px-3 py-2 text-sm">
              <div className="flex items-center justify-between">
                {"href" in o && typeof o.href === "string" ? (
                  <a href={o.href} className="font-medium text-accent hover:underline">
                    #{o.no}
                  </a>
                ) : (
                  <span className="font-medium">#{o.no}</span>
                )}
                <span className="tabular-nums">{formatMoneyUi(o.total, o.currency)}</span>
              </div>
              <div className="text-xs text-muted">
                {new Date(o.createdAt).toLocaleDateString(intlLocale(locale))} ·{" "}
                {t(`orders.status.${o.status}` as never) || o.status}
              </div>
              <div className="text-xs text-muted">
                {o.items.map((i) => `${i.name} × ${i.qty}`).join(", ")}
              </div>
              <ReorderButton
                slug={slug}
                plan={() =>
                  wa
                    ? miniAppReorderFn({ data: { slug, initData: wa.initData, orderId: o.id } })
                    : webMyReorderFn({ data: { slug, orderId: o.id } })
                }
              />
            </li>
          ))}
        </ul>
      )}
      {/* Магазин на v4: купленное — в кабинете v4 (файлы на языке покупателя, уроки). */}
      {showLibrary && data?.cabinetUrl && (
        <a className="btn-primary block w-full text-center" href={data.cabinetUrl}>
          {t("orders.cabinet")}
        </a>
      )}
      {view === "library" && data && data.library.length === 0 && !data.cabinetUrl && (
        <Empty>{t("orders.libraryEmpty")}</Empty>
      )}
      {showLibrary && data && data.library.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-muted">{t("orders.library")}</h2>
          <p className="mb-2 text-xs text-muted">{t("orders.libraryHint")}</p>
          <ul className="divide-y divide-line rounded-md border border-line">
            {data.library.map((f, i) => (
              <li key={i} className="flex items-center gap-3 px-3 py-2 text-sm">
                {f.cover ? (
                  <img
                    src={f.cover}
                    alt=""
                    loading="lazy"
                    className="h-10 w-10 shrink-0 rounded object-cover"
                  />
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-line/40">
                    📁
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block truncate text-accent hover:underline"
                  >
                    {f.name}
                  </a>
                  <span className="block truncate text-xs text-muted">
                    {f.item !== f.name ? `${f.item} · ` : ""}
                    {manyLangs ? `${f.lang.toUpperCase()} · ` : ""}#{f.orderNo}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {data.libraryNext != null && (
            <button className="btn-secondary mt-3 w-full" disabled={loadingMore} onClick={loadMore}>
              {t("orders.libraryMore")}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
