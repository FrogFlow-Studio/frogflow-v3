import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import {
  v4AdvanceFn,
  v4CaseActionFn,
  v4NoteFn,
  v4ReplyFn,
  v4SaveMethodFn,
  v4TodayFn,
} from "@/app/admin/v4-today.functions";
import { V4TrackForm } from "@/app/admin/v4-track-form";
import { intlLocale } from "@/app/i18n/admin";
import { Badge, Card, Empty, ErrorBox, PageTitle, useAction } from "@/app/ui";
import { canEdit, roleAllows } from "@/core/auth/roles";
import { isPanelAction, type PanelAction } from "@/v4/screens/actions";
import { sellerOrderLine } from "@/v4/screens/order-line";
import { catalogShelf, moneyBoardText } from "@/v4/screens/seller-day";
import { stockLine } from "@/v4/screens/school-stock";
import { panelT, type PanelKey } from "@/v4/screens/panel-texts";
import type { CaseCard, Light } from "@/v4/screens/screens";
import type { DeskOrder } from "@/app/admin/v4-today.server";

/**
 * «Сегодня (v4)»: дела магазина в новой версии платформы. Пока магазин не
 * перенесён в v4, страница только поясняет это — ничего не переключает.
 */
export const Route = createFileRoute("/admin/_authed/v4-today")({
  loader: ({ context }) => v4TodayFn({ data: { lang: context.shop.locale } }),
  component: V4TodayPage,
});

const TONE: Record<Light, "danger" | "warn" | "ok"> = {
  red: "danger",
  yellow: "warn",
  green: "ok",
};
const DOT: Record<Light, string> = { red: "🔴", yellow: "🟡", green: "🟢" };

const METHOD_KEY: Record<string, PanelKey> = {
  transfer: "methodTransfer",
  kaspi: "methodKaspi",
  stripe: "methodStripe",
  prodamus: "methodProdamus",
  apipay: "methodApipay",
  robokassa: "methodRobokassa",
  nowpayments: "methodNowpayments",
};

const STEP_KEY = {
  accepted: "stepAccepted",
  working: "stepWorking",
  ready: "stepReady",
  handed: "stepHanded",
} as const satisfies Record<string, PanelKey>;

const OUTCOME_TEXT: Partial<Record<string, PanelKey>> = {
  already: "already",
  case_not_found: "already",
  nothing_due: "nothingDue",
  reason_required: "reasonRequired",
};

function V4TodayPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  return (
    <>
      <PageTitle title={t("title")} subtitle={t("subtitle")} />
      {view.state === "not_connected" ? (
        <Empty>{t("notConnected")}</Empty>
      ) : view.state === "no_shop" ? (
        <Empty>{t("noShop")}</Empty>
      ) : (
        <>
          <div className="mb-4 space-y-3">
            {view.screen.cards.length === 0 ? (
              <Empty>{t("empty")}</Empty>
            ) : (
              view.screen.cards.map((c) => <CaseRow key={c.id} card={c} />)
            )}
          </div>
          <NoteLine />
          <Card title={t("deskOrders")}>
            {view.orders.length === 0 ? (
              <Empty>{t("empty")}</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {view.orders.map((o) => (
                  <OrderRow key={o.orderId} order={o} />
                ))}
              </ul>
            )}
            <Link
              to="/admin/v4-orders"
              search={{ filter: "all" }}
              className="btn-secondary mt-3 w-fit"
            >
              {t("ordersAll")}
            </Link>
          </Card>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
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
              <Link to="/admin/v4-catalog" className="btn-secondary mt-3 w-fit">
                {t("catalogOpen")}
              </Link>
            </Card>
            <Card title={t("deskSales")}>
              <p className="whitespace-pre-line text-sm">
                {moneyBoardText({
                  sales: view.sales,
                  methods: view.methods.map((m) => ({ kind: m.kind, currency: m.currency })),
                  balances: view.balances,
                  lang: shop.locale,
                })}
              </p>
            </Card>
            {view.vip ? (
              <Card title={t("deskVip")}>
                <p className="text-sm">
                  {t("vipMembers").replace(
                    "{n}",
                    view.vip.members == null ? "—" : String(view.vip.members),
                  )}
                </p>
                <p className="text-sm">{t("vipActive").replace("{n}", String(view.vip.active))}</p>
              </Card>
            ) : null}
          </div>
          {canEdit(shop.role) ? (
            <div className="mt-4">
              <Card title={t("methodTitle")}>
                {view.methods.length === 0 ? (
                  <Empty>{t("empty")}</Empty>
                ) : (
                  <ul className="mb-3 space-y-1 text-sm">
                    {view.methods.map((m) => (
                      <li key={m.id}>
                        {t(METHOD_KEY[m.kind] ?? "methodTitle")}
                        {m.country ? ` · ${m.country}` : ""} · {m.currency}
                        {m.details ? ` · ${m.details}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
                {/* Реквизиты меняет только владелец (сервер проверяет сам). */}
                {roleAllows(shop.role, "owner") ? <MethodForm /> : null}
              </Card>
            </div>
          ) : view.methods.length > 0 ? (
            <div className="mt-4">
              <Card title={t("methodTitle")}>
                <ul className="space-y-1 text-sm">
                  {view.methods.map((m) => (
                    <li key={m.id}>
                      {t(METHOD_KEY[m.kind] ?? "methodTitle")}
                      {m.country ? ` · ${m.country}` : ""} · {m.currency}
                      {m.details ? ` · ${m.details}` : ""}
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          ) : null}
          <div className="mt-4">
            <Card title={t("botDid")}>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <span>
                  <b>{view.screen.botDid.orders}</b> {t("orders")}
                </span>
                <span>
                  <b>{view.screen.botDid.paid}</b> {t("paid")}
                </span>
                <span>
                  <b>{view.screen.botDid.delivered}</b> {t("delivered")}
                </span>
                <span>
                  <b>{view.screen.botDid.commentsAnswered}</b> {t("comments")}
                </span>
                <span className="text-muted">
                  {t("aiLeft")}: ${(view.screen.aiRoomMicroUsd / 1_000_000).toFixed(2)}
                </span>
              </div>
            </Card>
          </div>
        </>
      )}
    </>
  );
}

function CaseRow({ card }: { card: CaseCard }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async (action: PanelAction) => {
    let reason: string | undefined;
    if (action === "receipt_accept" && !confirm(t("confirmAccept"))) return;
    if (action === "receipt_reject") {
      reason = prompt(t("rejectReason"))?.trim() || undefined;
      if (!reason) return;
    }
    const r = await v4CaseActionFn({ data: { caseId: card.id, action, reason } });
    if (!r.ok) {
      const k = OUTCOME_TEXT[r.code];
      setNote(k ? t(k) : r.code);
    }
    await router.invalidate();
  });
  const buttons = [card.primary, card.secondary].filter((b) => isPanelAction(b.action));
  const fmt = (d: Date) =>
    new Date(d).toLocaleString(intlLocale(shop.locale), { dateStyle: "short", timeStyle: "short" });
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">
            {DOT[card.light]} {card.title}
          </div>
          {card.subject ? <div className="text-sm text-muted">{card.subject}</div> : null}
        </div>
        {card.dueAt ? (
          <Badge tone={TONE[card.light]}>
            {t("due")}: {fmt(card.dueAt)}
          </Badge>
        ) : null}
      </div>
      {canEdit(shop.role) && card.primary.action === "reply_buyer" ? (
        <ReplyBox caseId={card.id} />
      ) : null}
      {canEdit(shop.role) && buttons.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {buttons.map((b, i) => (
            <button
              key={b.action}
              type="button"
              disabled={act.busy}
              className={i === 0 ? "btn-primary" : "btn-secondary"}
              onClick={() => void act.run(b.action as PanelAction).catch(() => {})}
            >
              {b.label}
            </button>
          ))}
        </div>
      ) : null}
      {note ? <div className="mt-2 text-sm text-muted">{note}</div> : null}
      <ErrorBox error={act.error} />
    </div>
  );
}

function NoteLine() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [line, setLine] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4NoteFn({ data: { line } });
    if (!r.ok) setNote(r.code);
    else {
      setLine("");
      setNote(t("saved"));
    }
    await router.invalidate();
  });
  if (!canEdit(shop.role)) return null;
  return (
    <form
      className="mb-4 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (line.trim()) void act.run().catch(() => {});
      }}
    >
      <input
        value={line}
        maxLength={500}
        placeholder={t("noteLine")}
        onChange={(e) => setLine(e.target.value)}
        className="min-w-0 flex-1 rounded border px-2 py-1 text-sm"
      />
      <button type="submit" className="btn-secondary" disabled={act.busy || !line.trim()}>
        {t("noteSave")}
      </button>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
    </form>
  );
}

function OrderRow({ order }: { order: DeskOrder }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4AdvanceFn({ data: { orderId: order.orderId } });
    if (!r.ok) setNote(r.code);
    await router.invalidate();
  });
  const line = order.sheet || sellerOrderLine(order, shop.locale);
  if (!canEdit(shop.role)) {
    return <li className="whitespace-pre-line">{line}</li>;
  }
  return (
    <li className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="whitespace-pre-line">{line}</span>
        {order.nextStep ? (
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
      {order.status === "cancelled" || order.status === "expired" ? null : (
        <V4TrackForm orderId={order.orderId} lang={shop.locale} />
      )}
    </li>
  );
}

function ReplyBox({ caseId }: { caseId: string }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4ReplyFn({ data: { caseId, text } });
    if (!r.ok) setNote(r.code);
    else {
      setText("");
      setNote(t("saved"));
    }
    await router.invalidate();
  });
  return (
    <form
      className="mt-3 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        void act.run().catch(() => {});
      }}
    >
      <input
        className="input min-w-0 flex-1"
        value={text}
        maxLength={4000}
        placeholder={t("deskReply")}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn-secondary" disabled={act.busy || !text.trim()}>
        {t("deskSend")}
      </button>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
    </form>
  );
}

function MethodForm() {
  const t = panelT(Route.useRouteContext().shop.locale);
  const router = useRouter();
  const [kind, setKind] = useState<
    "transfer" | "kaspi" | "stripe" | "prodamus" | "apipay" | "robokassa" | "nowpayments"
  >("transfer");
  const [country, setCountry] = useState("KZ");
  const [currency, setCurrency] = useState("KZT");
  const [details, setDetails] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4SaveMethodFn({
      data: {
        kind,
        country: country.trim() ? country.trim().toUpperCase() : null,
        currency: currency.trim().toUpperCase(),
        details: details.trim(),
      },
    });
    setNote(r.ok ? t("saved") : r.code);
    if (r.ok) setDetails("");
    await router.invalidate();
  });
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <select
        className="input"
        aria-label={t("methodTitle")}
        value={kind}
        onChange={(e) => setKind(e.target.value as typeof kind)}
      >
        {(
          ["transfer", "kaspi", "stripe", "prodamus", "apipay", "robokassa", "nowpayments"] as const
        ).map((k) => (
          <option key={k} value={k}>
            {t(METHOD_KEY[k]!)}
          </option>
        ))}
      </select>
      <div className="flex flex-wrap gap-2">
        <input
          className="input w-24"
          value={country}
          maxLength={2}
          placeholder={t("methodCountry")}
          onChange={(e) => setCountry(e.target.value.toUpperCase())}
        />
        <input
          className="input w-28"
          value={currency}
          maxLength={3}
          placeholder={t("methodCurrency")}
          onChange={(e) => setCurrency(e.target.value.toUpperCase())}
        />
      </div>
      <input
        className="input"
        value={details}
        maxLength={2000}
        placeholder={t("methodDetails")}
        onChange={(e) => setDetails(e.target.value)}
      />
      <button type="submit" className="btn-primary w-fit" disabled={act.busy}>
        {t("save")}
      </button>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </form>
  );
}
