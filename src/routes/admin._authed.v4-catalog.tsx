import { createFileRoute } from "@tanstack/react-router";
import { v4TodayFn } from "@/app/admin/v4-today.functions";
import { V4ProductDesk } from "@/app/admin/v4-product-desk";
import { Card, Empty, PageTitle } from "@/app/ui";
import { canEdit } from "@/core/auth/roles";
import { panelT } from "@/v4/screens/panel-texts";
import { catalogShelf } from "@/v4/screens/seller-day";
import { stockLine } from "@/v4/screens/school-stock";
import type { SellerLang } from "@/v4/screens/screens";

/**
 * «Каталог (v4)» — раздел новой панели: товары магазина, правка, склад и уроки
 * клуба. Данные — тот же снимок, что у «Сегодня» (v4TodayFn), запись — те же
 * серверные функции (v4SaveProductFn и др.), роли проверяет сервер.
 */
export const Route = createFileRoute("/admin/_authed/v4-catalog")({
  loader: ({ context }) => v4TodayFn({ data: { lang: context.shop.locale } }),
  component: V4CatalogPage,
});

function V4CatalogPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const lang: SellerLang =
    shop.locale === "kk" || shop.locale === "en" || shop.locale === "uz" ? shop.locale : "ru";
  return (
    <>
      <PageTitle title={t("catalogTitle")} subtitle={t("catalogSubtitle")} />
      {view.state === "not_connected" ? (
        <Empty>{t("notConnected")}</Empty>
      ) : view.state === "no_shop" ? (
        <Empty>{t("noShop")}</Empty>
      ) : (
        <Card title={t("deskCatalog")}>
          {view.products.length === 0 ? (
            <Empty>{t("empty")}</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {view.products.map((p) => (
                <li key={p.id} className="whitespace-pre-line">
                  {catalogShelf({
                    title: p.title,
                    priceMinor: p.priceMinor,
                    currency: view.orders[0]?.currency ?? view.sales[0]?.currency ?? "KZT",
                    lang: shop.locale,
                    photo: view.photos[p.id] === true,
                    productId: p.id,
                    ...(view.shopUrl ? { shopBase: view.shopUrl } : {}),
                  })}
                  {p.trackStock ? `\n${stockLine(p.onHand, shop.locale)}` : ""}
                </li>
              ))}
            </ul>
          )}
          {canEdit(shop.role) ? (
            <V4ProductDesk products={view.products} lessons={view.lessons} lang={lang} />
          ) : null}
        </Card>
      )}
    </>
  );
}
