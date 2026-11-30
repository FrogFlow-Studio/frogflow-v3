import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { v4BuyersFn } from "@/app/admin/v4-buyer.functions";
import type { V4BuyerRow } from "@/app/admin/v4-buyer.server";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, ErrorBox, PageTitle, useAction } from "@/app/ui";
import { panelT } from "@/v4/screens/panel-texts";

/**
 * «Покупатели (v4)» — раздел новой панели: покупатели магазина, новые сверху,
 * страницами по 50 («Показать ещё» берёт следующую по ключу, ничего не теряя).
 */
export const Route = createFileRoute("/admin/_authed/v4-buyers")({
  loader: () => v4BuyersFn({ data: {} }),
  component: V4BuyersPage,
});

function V4BuyersPage() {
  const first = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const loc = intlLocale(shop.locale);
  const [more, setMore] = useState<V4BuyerRow[]>([]);
  const [next, setNext] = useState(first.state === "ready" ? first.next : null);
  const act = useAction(async () => {
    if (!next) return;
    const r = await v4BuyersFn({ data: { afterAt: next.at, afterId: next.id } });
    if (r.state !== "ready") return;
    setMore((m) => [...m, ...r.rows]);
    setNext(r.next);
  });
  if (first.state === "not_connected")
    return (
      <>
        <PageTitle title={t("buyersTitle")} subtitle={t("buyersSubtitle")} />
        <Empty>{t("notConnected")}</Empty>
      </>
    );
  const rows = [...first.rows, ...more];
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(loc) : "—");
  return (
    <>
      <PageTitle title={t("buyersTitle")} subtitle={t("buyersSubtitle")} />
      <Card>
        {rows.length === 0 ? (
          <Empty>{t("empty")}</Empty>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {rows.map((b) => (
              <li key={b.buyerId} className="py-2">
                <div className="font-medium">{b.name || t("buyerNoName")}</div>
                <div className="text-muted">
                  {[b.contacts, b.country, b.language].filter(Boolean).join(" · ")}
                </div>
                <div>
                  {t("buyerOrders")
                    .replace("{n}", String(b.orders))
                    .replace("{p}", String(b.paidOrders))}
                  {b.lastOrderAt ? ` · ${t("buyerLast")}: ${date(b.lastOrderAt)}` : ""}
                </div>
              </li>
            ))}
          </ul>
        )}
        {next ? (
          <button
            type="button"
            className="btn-secondary mt-3"
            disabled={act.busy}
            onClick={() => void act.run()}
          >
            {t("buyersMore")}
          </button>
        ) : null}
        <ErrorBox error={act.error} />
      </Card>
    </>
  );
}
