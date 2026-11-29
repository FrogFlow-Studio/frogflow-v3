import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { v4OrdersFn } from "@/app/admin/v4-orders.functions";
import type { V4OrderRow } from "@/app/admin/v4-orders.server";
import { v4AdvanceFn } from "@/app/admin/v4-today.functions";
import { V4TrackForm } from "@/app/admin/v4-track-form";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, PageTitle, useAction } from "@/app/ui";
import { canEdit } from "@/core/auth/roles";
import { ORDER_FILTERS, type OrderFilter } from "@/v4/core/platform";
import { sellerOrderLine } from "@/v4/screens/order-line";
import { panelT, type PanelKey } from "@/v4/screens/panel-texts";

/**
 * «Заказы (v4)»: все заказы магазина в схеме v4 постранично (045), без обрезки.
 * Фильтр и номер — в адресе; «Показать ещё» идёт по курсору (дата, id).
 */
const searchSchema = z.object({
  filter: z.enum(ORDER_FILTERS).catch("all"),
  no: z.coerce.number().int().positive().optional().catch(undefined),
  at: z.string().optional().catch(undefined),
  id: z.string().uuid().optional().catch(undefined),
});

export const Route = createFileRoute("/admin/_authed/v4-orders")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) =>
    v4OrdersFn({
      data: {
        filter: deps.filter,
        no: deps.no ?? null,
        after: deps.at && deps.id ? { at: deps.at, id: deps.id } : null,
      },
    }),
  component: V4OrdersPage,
});

const FILTER_KEY: Record<OrderFilter, PanelKey> = {
  all: "filterAll",
  unpaid: "filterUnpaid",
  ship: "filterShip",
  done: "filterDone",
  closed: "filterClosed",
};

const STEP_KEY = {
  accepted: "stepAccepted",
  working: "stepWorking",
  ready: "stepReady",
  handed: "stepHanded",
} as const satisfies Record<string, PanelKey>;

function V4OrdersPage() {
  const view = Route.useLoaderData();
  const search = Route.useSearch();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const navigate = useNavigate({ from: Route.fullPath });
  const [no, setNo] = useState(search.no ? String(search.no) : "");
  return (
    <>
      <PageTitle title={t("ordersTitle")} subtitle={t("ordersSubtitle")} />
      {view.state === "not_connected" ? (
        <Empty>{t("notConnected")}</Empty>
      ) : view.state === "no_shop" ? (
        <Empty>{t("noShop")}</Empty>
      ) : (
        <Card title={t("ordersFound").replace("{n}", String(view.total))}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {ORDER_FILTERS.map((f) => (
              <Link
                key={f}
                to="/admin/v4-orders"
                search={{ filter: f }}
                className={f === search.filter ? "btn-primary" : "btn-secondary"}
                aria-current={f === search.filter ? "page" : undefined}
              >
                {t(FILTER_KEY[f])}
              </Link>
            ))}
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number(no.trim());
                void navigate({
                  search: {
                    filter: search.filter,
                    ...(Number.isInteger(n) && n > 0 ? { no: n } : {}),
                  },
                });
              }}
            >
              <input
                className="input w-36"
                inputMode="numeric"
                aria-label={t("orderNoSearch")}
                placeholder={t("orderNoSearch")}
                value={no}
                onChange={(e) => setNo(e.target.value)}
              />
            </form>
          </div>
          {view.rows.length === 0 ? (
            <Empty>{t("empty")}</Empty>
          ) : (
            <ul className="space-y-3 text-sm">
              {view.rows.map((o) => (
                <OrderLine key={o.orderId} order={o} />
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {search.at ? (
              <Link
                to="/admin/v4-orders"
                search={{ filter: search.filter, ...(search.no ? { no: search.no } : {}) }}
                className="btn-secondary"
              >
                {t("ordersFirst")}
              </Link>
            ) : null}
            {view.next ? (
              <Link
                to="/admin/v4-orders"
                search={{
                  filter: search.filter,
                  ...(search.no ? { no: search.no } : {}),
                  at: view.next.at,
                  id: view.next.id,
                }}
                className="btn-secondary"
              >
                {t("ordersMore")}
              </Link>
            ) : null}
          </div>
        </Card>
      )}
      {view.state === "ready" && canEdit(shop.role) ? <ExportBox /> : null}
      {view.state === "ready" && shop.modules.coupons ? (
        <div className="mt-4">
          <Link to="/admin/v4-promos" className="btn-secondary">
            {t("promosLink")}
          </Link>
        </div>
      ) : null}
    </>
  );
}

/** Выгрузка в Excel: заказы за период и покупатели (модуль excel_export, не ниже менеджера). */
function ExportBox() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const q = new URLSearchParams({ lang: shop.locale });
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  return (
    <div className="mt-4">
      <Card title={t("exportTitle")}>
        <p className="mb-2 text-sm text-muted">{t("exportHint")}</p>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col gap-1">
            {t("exportFrom")}
            <input
              className="input"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("exportTo")}
            <input
              className="input"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <a
            className="btn-secondary"
            href={`/api/admin/v4-export/orders?${q.toString()}`}
            download
          >
            {t("exportOrders")}
          </a>
          <a
            className="btn-secondary"
            href={`/api/admin/v4-export/buyers?lang=${shop.locale}`}
            download
          >
            {t("exportBuyers")}
          </a>
        </div>
      </Card>
    </div>
  );
}

function OrderLine({ order }: { order: V4OrderRow }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4AdvanceFn({ data: { orderId: order.orderId } });
    if (!r.ok) setNote(r.code);
    await router.invalidate();
  });
  const money = sellerOrderLine(
    {
      ...order,
      moneyState: order.moneyState as Parameters<typeof sellerOrderLine>[0]["moneyState"],
    },
    shop.locale,
  );
  const when = new Date(order.createdAt).toLocaleString(intlLocale(shop.locale), {
    dateStyle: "short",
    timeStyle: "short",
  });
  const details = [
    when,
    order.buyerName,
    order.items.join(", "),
    order.step ? t(STEP_KEY[order.step as keyof typeof STEP_KEY] ?? "deskStep") : null,
    order.tracking ? `${t("trackLabel")}: ${order.tracking}` : null,
  ].filter(Boolean);
  const open = order.status !== "cancelled" && order.status !== "expired";
  return (
    <li className="flex flex-col gap-2 border-b border-line pb-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <b>{money}</b>
          <br />
          <span className="text-muted">{details.join(" · ")}</span>
        </span>
        {order.nextStep && canEdit(shop.role) ? (
          <button
            type="button"
            className="btn-secondary"
            disabled={act.busy}
            onClick={() => void act.run().catch(() => {})}
          >
            {t("deskStep")}: {t(STEP_KEY[order.nextStep])}
          </button>
        ) : null}
        {note ? <span className="text-muted">{note}</span> : null}
      </div>
      {open && canEdit(shop.role) ? (
        <V4TrackForm orderId={order.orderId} lang={shop.locale} />
      ) : null}
    </li>
  );
}
