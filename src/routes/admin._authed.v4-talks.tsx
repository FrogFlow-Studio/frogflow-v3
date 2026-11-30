import { createFileRoute } from "@tanstack/react-router";
import { V4CaseRow } from "@/app/admin/v4-case-row";
import { v4TodayFn } from "@/app/admin/v4-today.functions";
import { Empty, PageTitle } from "@/app/ui";
import { panelT } from "@/v4/screens/panel-texts";

/**
 * «Разговоры (v4)» — раздел новой панели: дела, где покупатель ждёт ответа
 * продавца (кнопка «Ответить»). Ответ — та же серверная функция, что на
 * «Сегодня» (v4ReplyFn): уходит покупателю в его канал, дело закрывается.
 */
export const Route = createFileRoute("/admin/_authed/v4-talks")({
  loader: ({ context }) => v4TodayFn({ data: { lang: context.shop.locale } }),
  component: V4TalksPage,
});

function V4TalksPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  if (view.state !== "ready")
    return (
      <>
        <PageTitle title={t("talksTitle")} subtitle={t("talksSubtitle")} />
        <Empty>{t(view.state === "not_connected" ? "notConnected" : "noShop")}</Empty>
      </>
    );
  const talks = view.screen.cards.filter(
    (c) => c.primary.action === "reply_buyer" || c.secondary.action === "reply_buyer",
  );
  return (
    <>
      <PageTitle title={t("talksTitle")} subtitle={t("talksSubtitle")} />
      <div className="space-y-3">
        {talks.length === 0 ? (
          <Empty>{t("talksEmpty")}</Empty>
        ) : (
          talks.map((c) => (
            <V4CaseRow
              key={c.id}
              card={c}
              shop={shop}
              products={view.products
                .filter((p) => p.status === "active")
                .map((p) => ({ id: p.id, title: p.title }))}
            />
          ))
        )}
      </div>
    </>
  );
}
