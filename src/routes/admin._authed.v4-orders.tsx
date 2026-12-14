import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import {
  v4DeleteOrderViewFn,
  v4OrderViewsFn,
  v4RemindUnpaidFn,
  v4SaveOrderViewFn,
} from "@/app/admin/v4-order-views.functions";
import { v4OrdersFn } from "@/app/admin/v4-orders.functions";
import type { V4OrderRow } from "@/app/admin/v4-orders.server";
import { v4AdvanceFn, v4BulkAdvanceFn } from "@/app/admin/v4-today.functions";
import { V4CourierForm, V4PackPhotoForm, V4TrackForm } from "@/app/admin/v4-track-form";
import { V4DocsForm } from "@/app/admin/v4-docs-form";
import { V4OrderMoneyForm } from "@/app/admin/v4-order-money-form";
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
  older: z.coerce.number().int().min(1).max(720).optional().catch(undefined),
  at: z.string().optional().catch(undefined),
  id: z.string().uuid().optional().catch(undefined),
});

export const Route = createFileRoute("/admin/_authed/v4-orders")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) => {
    const [orders, views] = await Promise.all([
      v4OrdersFn({
        data: {
          filter: deps.filter,
          no: deps.no ?? null,
          older: deps.older ?? null,
          after: deps.at && deps.id ? { at: deps.at, id: deps.id } : null,
        },
      }),
      // Бухгалтеру виды не нужны (его разделы — только чтение заказов и оплат).
      context.shop.role === "accountant" ? null : v4OrderViewsFn(),
    ]);
    return { orders, views };
  },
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
  const { orders: view, views } = Route.useLoaderData();
  const search = Route.useSearch();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const navigate = useNavigate({ from: Route.fullPath });
  const [no, setNo] = useState(search.no ? String(search.no) : "");
  const [older, setOlder] = useState(search.older ? String(search.older) : "");
  // Выбранные для массового «следующий шаг»: заказ → шаг, который видел продавец.
  const [picked, setPicked] = useState<Record<string, NonNullable<V4OrderRow["nextStep"]>>>({});
  const [bulkNote, setBulkNote] = useState<string | null>(null);
  const router = useRouter();
  const bulk = useAction(async () => {
    const items = Object.entries(picked).map(([orderId, step]) => ({ orderId, step }));
    if (!items.length) return;
    const r = await v4BulkAdvanceFn({ data: { items } });
    setPicked({});
    setBulkNote(
      t("bulkDone").replace("{done}", String(r.done)).replace("{skipped}", String(r.skipped)),
    );
    await router.invalidate();
  });
  const pickedCount = Object.keys(picked).length;
  const keep = (extra: { no?: number; older?: number } = {}) => ({
    filter: search.filter,
    ...(search.no ? { no: search.no } : {}),
    ...(search.older ? { older: search.older } : {}),
    ...extra,
  });
  return (
    <>
      <PageTitle title={t("ordersTitle")} subtitle={t("ordersSubtitle")} />
      {view.state === "not_connected" ? (
        <Empty>{t("notConnected")}</Empty>
      ) : view.state === "no_shop" ? (
        <Empty>{t("noShop")}</Empty>
      ) : (
        <Card
          title={
            t("ordersFound").replace("{n}", String(view.total)) +
            (search.older ? ` · ${t("olderShown").replace("{n}", String(search.older))}` : "")
          }
        >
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
                const h = Number(older.trim());
                void navigate({
                  search: {
                    filter: search.filter,
                    ...(Number.isInteger(n) && n > 0 ? { no: n } : {}),
                    ...(Number.isInteger(h) && h >= 1 && h <= 720 ? { older: h } : {}),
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
              <input
                className="input w-36"
                inputMode="numeric"
                aria-label={t("olderHours")}
                placeholder={t("olderHours")}
                value={older}
                onChange={(e) => setOlder(e.target.value)}
              />
              <button type="submit" className="btn-secondary">
                {t("ordersApply")}
              </button>
            </form>
          </div>
          {view.rows.length === 0 ? (
            <Empty>{t("ordersEmpty")}</Empty>
          ) : (
            <ul className="space-y-3 text-sm">
              {view.rows.map((o) => (
                <OrderLine
                  key={o.orderId}
                  order={o}
                  picked={o.orderId in picked}
                  onPick={(on) =>
                    setPicked((p) => {
                      const next = { ...p };
                      if (on && o.nextStep) next[o.orderId] = o.nextStep;
                      else delete next[o.orderId];
                      return next;
                    })
                  }
                />
              ))}
            </ul>
          )}
          {canEdit(shop.role) && (pickedCount > 0 || bulkNote) ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              {pickedCount > 0 ? (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={bulk.busy}
                  onClick={() => void bulk.run().catch(() => {})}
                >
                  {t("bulkAdvance").replace("{n}", String(pickedCount))}
                </button>
              ) : null}
              {bulkNote ? <span className="text-muted">{bulkNote}</span> : null}
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {search.at ? (
              <Link to="/admin/v4-orders" search={keep()} className="btn-secondary">
                {t("ordersFirst")}
              </Link>
            ) : null}
            {view.next ? (
              <Link
                to="/admin/v4-orders"
                search={{ ...keep(), at: view.next.at, id: view.next.id }}
                className="btn-secondary"
              >
                {t("ordersMore")}
              </Link>
            ) : null}
          </div>
        </Card>
      )}
      {view.state === "ready" && views?.connected ? <ViewsBox views={views.views} /> : null}
      {view.state === "ready" &&
      views?.connected &&
      search.filter === "unpaid" &&
      canEdit(shop.role) ? (
        <RemindBox initial={search.older ?? 2} />
      ) : null}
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

type SavedView = { id: string; name: string; filter: OrderFilter; olderHours: number | null };

/** Сохранённые виды (060): ссылка открывает фильтр; менеджер сохраняет текущий и удаляет. */
function ViewsBox({ views }: { views: SavedView[] }) {
  const { shop } = Route.useRouteContext();
  const search = Route.useSearch();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [name, setName] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const save = useAction(async () => {
    const r = await v4SaveOrderViewFn({
      data: { name: name.trim(), filter: search.filter, olderHours: search.older ?? null },
    });
    if (!r.ok) setNote(r.code === "full" ? t("viewsFull") : r.code);
    else {
      setName("");
      setNote(null);
    }
    await router.invalidate();
  });
  const drop = useAction(async (id: string) => {
    await v4DeleteOrderViewFn({ data: { id } });
    await router.invalidate();
  });
  if (!views.length && !canEdit(shop.role)) return null;
  return (
    <div className="mt-4">
      <Card title={t("viewsTitle")}>
        <ul className="mb-3 flex flex-wrap gap-2 text-sm">
          {views.map((v) => (
            <li key={v.id} className="flex items-center gap-1">
              <Link
                to="/admin/v4-orders"
                search={{ filter: v.filter, ...(v.olderHours ? { older: v.olderHours } : {}) }}
                className={
                  v.filter === search.filter && (v.olderHours ?? undefined) === search.older
                    ? "btn-primary"
                    : "btn-secondary"
                }
              >
                {v.name}
              </Link>
              {canEdit(shop.role) ? (
                <button
                  type="button"
                  className="btn-secondary"
                  aria-label={`${t("viewDelete")}: ${v.name}`}
                  disabled={drop.busy}
                  onClick={() => void drop.run(v.id).catch(() => {})}
                >
                  ×
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {canEdit(shop.role) ? (
          <form
            className="flex flex-wrap items-center gap-2 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void save.run().catch(() => {});
            }}
          >
            <input
              className="input w-48"
              maxLength={40}
              aria-label={t("viewName")}
              placeholder={t("viewName")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit" className="btn-secondary" disabled={save.busy || !name.trim()}>
              {t("viewSave")}
            </button>
            {note ? <span className="text-muted">{note}</span> : null}
          </form>
        ) : null}
      </Card>
    </div>
  );
}

/** «Напомнить об оплате» (060): двухшаговая кнопка, каждому заказу — одно напоминание. */
function RemindBox({ initial }: { initial: number }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [hours, setHours] = useState(String(initial));
  const [sure, setSure] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const h = Number(hours.trim());
  const valid = Number.isInteger(h) && h >= 1 && h <= 720;
  const act = useAction(async () => {
    const r = await v4RemindUnpaidFn({ data: { olderHours: h } });
    setSure(false);
    setDone(
      r.ok
        ? t("remindDone")
            .replace("{q}", String(r.data.queued))
            .replace("{a}", String(r.data.already))
        : r.code,
    );
    await router.invalidate();
  });
  return (
    <div className="mt-4">
      <Card title={t("remindTitle")}>
        <p className="mb-2 text-sm text-muted">{t("remindHint")}</p>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col gap-1">
            {t("olderHours")}
            <input
              className="input w-28"
              inputMode="numeric"
              value={hours}
              onChange={(e) => {
                setHours(e.target.value);
                setSure(false);
              }}
            />
          </label>
          {sure ? (
            <button
              type="button"
              className="btn-primary"
              disabled={act.busy || !valid}
              onClick={() => void act.run().catch(() => {})}
            >
              {t("remindConfirm")}
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary"
              disabled={!valid}
              onClick={() => {
                setDone(null);
                setSure(true);
              }}
            >
              {t("remindTitle")}
            </button>
          )}
        </div>
        {done ? <p className="mt-2 text-sm">{done}</p> : null}
      </Card>
    </div>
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

function OrderLine({
  order,
  picked,
  onPick,
}: {
  order: V4OrderRow;
  picked: boolean;
  onPick: (on: boolean) => void;
}) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4AdvanceFn({
      data: { orderId: order.orderId, ...(order.nextStep ? { step: order.nextStep } : {}) },
    });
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
  const d = order.delivery;
  const where = d ? [d.on, d.slot, d.zone, d.address, d.phone].filter(Boolean).join(" · ") : "";
  return (
    <li className="flex flex-col gap-2 border-b border-line pb-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-start gap-2">
          {order.nextStep && canEdit(shop.role) ? (
            <input
              type="checkbox"
              className="mt-1"
              aria-label={t("bulkSelect").replace("{no}", String(order.no))}
              checked={picked}
              onChange={(e) => onPick(e.target.checked)}
            />
          ) : null}
          <span>
            <b>{money}</b>
            <br />
            <span className="text-muted">{details.join(" · ")}</span>
            {where ? (
              <>
                <br />
                <span>
                  {t("deliveryLine")}: {where}
                </span>
              </>
            ) : null}
            {d?.note ? (
              <>
                <br />
                <span className="text-muted">
                  {t("deliveryNote")}: {d.note}
                </span>
              </>
            ) : null}
          </span>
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
      {open && canEdit(shop.role) ? (
        <V4PackPhotoForm orderId={order.orderId} lang={shop.locale} />
      ) : null}
      {open && canEdit(shop.role) && shop.modules.courier ? (
        <V4CourierForm orderId={order.orderId} lang={shop.locale} />
      ) : null}
      {canEdit(shop.role) && (open || order.paidMinor > 0) ? (
        <V4OrderMoneyForm
          orderId={order.orderId}
          lang={shop.locale}
          open={open}
          paidMinor={order.paidMinor}
          dueMinor={order.dueMinor}
        />
      ) : null}
      {order.status !== "cancelled" && order.status !== "expired" ? (
        <V4DocsForm orderId={order.orderId} lang={shop.locale} canEdit={shop.role !== "viewer"} />
      ) : null}
    </li>
  );
}
