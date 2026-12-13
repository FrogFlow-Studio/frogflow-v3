import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4IssueGiftFn } from "@/app/admin/v4-gifts.functions";
import { v4CreatePromoFn, v4PromosFn, v4TogglePromoFn } from "@/app/admin/v4-promos.functions";
import { v4PointsFn, v4SavePointsFn } from "@/app/admin/v4-points.functions";
import { v4LimitedOffersFn } from "@/app/admin/v4-offers.functions";
import { V4OffersCard } from "@/app/admin/v4-offers-card";
import type { V4PointsView } from "@/app/admin/v4-points.server";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, PageTitle, useAction } from "@/app/ui";
import { canEdit } from "@/core/auth/roles";
import type { PromoRow } from "@/v4/core/promo";
import { panelT } from "@/v4/screens/panel-texts";

/**
 * «Промокоды (v4)» (047): список кодов с использованиями, новый код, выключить.
 * Покупатель вводит код на карточке заказа в чате, пока заказ не оплачен.
 * С модулем сертификатов — выпуск подарочного сертификата (18.9): код гасится в чате.
 * С модулем лояльности — проценты баллов (121): начисление и списание в чате.
 */
export const Route = createFileRoute("/admin/_authed/v4-promos")({
  beforeLoad: ({ context }) => {
    if (
      !context.shop.modules.coupons &&
      !context.shop.modules.loyalty &&
      !context.shop.modules.limited_offers
    )
      throw redirect({ to: "/admin/locked/$module", params: { module: "coupons" } });
  },
  loader: async ({ context }) => ({
    promos: context.shop.modules.coupons ? await v4PromosFn() : null,
    points: context.shop.modules.loyalty ? await v4PointsFn() : null,
    offers: context.shop.modules.limited_offers ? await v4LimitedOffersFn() : null,
  }),
  component: V4PromosPage,
});

function V4PromosPage() {
  const { promos: view, points, offers } = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  return (
    <>
      <PageTitle title={t("promosTitle")} subtitle={t("promosSubtitle")} />
      {points?.state === "ready" ? <PointsCard view={points} /> : null}
      {offers?.state === "ready" ? (
        <V4OffersCard view={offers} lang={shop.locale} role={shop.role} />
      ) : null}
      {!view ? null : view.state === "not_connected" ? (
        <Empty>{t("notConnected")}</Empty>
      ) : view.state === "no_shop" ? (
        <Empty>{t("noShop")}</Empty>
      ) : (
        <>
          {canEdit(shop.role) ? <NewPromo /> : null}
          {canEdit(shop.role) && shop.modules.gift_certificates ? <NewGift /> : null}
          <Card title={t("promosLink")}>
            {view.rows.length === 0 ? (
              <Empty>{t("promoNone")}</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {view.rows.map((p) => (
                  <PromoLine key={p.id} promo={p} />
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </>
  );
}

function PointsCard({ view }: { view: Extract<V4PointsView, { state: "ready" }> }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const editable = canEdit(shop.role);
  const [earn, setEarn] = useState(String(view.earnPct));
  const [redeem, setRedeem] = useState(String(view.redeemPct));
  const [note, setNote] = useState<string | null>(null);
  const pct = (v: string) => Number(v.replace(",", "."));
  const act = useAction(async () => {
    const e = pct(earn);
    const r = pct(redeem);
    if (!Number.isFinite(e) || !Number.isFinite(r) || e < 0 || e > 100 || r < 0 || r > 100) {
      setNote(t("pointsBad"));
      return;
    }
    await v4SavePointsFn({ data: { earnPct: e, redeemPct: r } });
    setNote(t("pointsSaved"));
    await router.invalidate();
  });
  return (
    <div className="mb-4">
      <Card title={t("pointsTitle")}>
        <p className="mb-2 text-sm text-gray-600">
          {t("pointsHint").replace("{currency}", view.baseCurrency)}
        </p>
        <form
          className="flex flex-wrap items-end gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setNote(t("pointsBad")));
          }}
        >
          <label className="flex flex-col gap-1">
            {t("pointsEarn")}
            <input
              className="input w-24"
              inputMode="decimal"
              disabled={!editable}
              value={earn}
              onChange={(e) => setEarn(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("pointsRedeem")}
            <input
              className="input w-24"
              inputMode="decimal"
              disabled={!editable}
              value={redeem}
              onChange={(e) => setRedeem(e.target.value)}
            />
          </label>
          {editable ? (
            <button type="submit" className="btn-primary" disabled={act.busy}>
              {t("pointsSave")}
            </button>
          ) : null}
          {note ? <span>{note}</span> : null}
        </form>
        <p className="mt-2 text-sm">
          {t("pointsOutstanding")}: {view.outstanding}
        </p>
      </Card>
    </div>
  );
}

function NewPromo() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"percent" | "fixed">("percent");
  const [value, setValue] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [once, setOnce] = useState(false);
  const [until, setUntil] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4CreatePromoFn({
      data: {
        code,
        kind,
        value: Number(value.replace(",", ".")),
        maxUses: maxUses.trim() ? Number(maxUses) : null,
        oncePerBuyer: once,
        expiresAt: until ? new Date(`${until}T23:59:59`).toISOString() : null,
      },
    });
    if (r.ok) {
      setNote(t("promoCreated"));
      setCode("");
      setValue("");
      setMaxUses("");
      setUntil("");
      setOnce(false);
      await router.invalidate();
    } else setNote(r.reason === "taken" ? t("promoTaken") : t("promoBad"));
  });
  return (
    <div className="mb-4">
      <Card title={t("promoCreate")}>
        <form
          className="flex flex-wrap items-end gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setNote(t("promoBad")));
          }}
        >
          <label className="flex flex-col gap-1">
            {t("promoCode")}
            <input
              className="input w-36"
              value={code}
              required
              minLength={3}
              maxLength={32}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("promoValue")}
            <span className="flex gap-1">
              <input
                className="input w-24"
                inputMode="decimal"
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
              <select
                className="input"
                aria-label={t("promoValue")}
                value={kind}
                onChange={(e) => setKind(e.target.value === "fixed" ? "fixed" : "percent")}
              >
                <option value="percent">{t("promoPercent")} %</option>
                <option value="fixed">{t("promoFixed")}</option>
              </select>
            </span>
          </label>
          <label className="flex flex-col gap-1">
            {t("promoMaxUses")}
            <input
              className="input w-28"
              inputMode="numeric"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("promoExpires")}
            <input
              className="input"
              type="date"
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={once} onChange={(e) => setOnce(e.target.checked)} />
            {t("promoOnce")}
          </label>
          <button type="submit" className="btn-primary" disabled={act.busy}>
            {t("promoCreate")}
          </button>
          {note ? <span className="text-muted">{note}</span> : null}
        </form>
      </Card>
    </div>
  );
}

function NewGift() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("KZT");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const face = Math.round(Number(amount.replace(",", ".")) * 100);
    const r = await v4IssueGiftFn({
      data: { code, faceMinor: face, currency: currency.trim().toUpperCase(), buyerId: null },
    });
    if (!r.ok) setNote(t("giftNotV4"));
    else if (!r.id) setNote(t("promoTaken"));
    else {
      setNote(t("giftIssued"));
      setCode("");
      setAmount("");
    }
  });
  return (
    <div className="mb-4">
      <Card title={t("giftTitle")}>
        <p className="mb-2 text-sm text-muted">{t("giftHint")}</p>
        <form
          className="flex flex-wrap items-end gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setNote(t("giftBad")));
          }}
        >
          <label className="flex flex-col gap-1">
            {t("promoCode")}
            <input
              className="input w-36"
              value={code}
              required
              minLength={3}
              maxLength={32}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("giftAmount")}
            <input
              className="input w-28"
              inputMode="decimal"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("giftCurrency")}
            <input
              className="input w-20"
              required
              maxLength={3}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            />
          </label>
          <button type="submit" className="btn-primary" disabled={act.busy}>
            {t("giftIssue")}
          </button>
          {note ? <span className="text-muted">{note}</span> : null}
        </form>
      </Card>
    </div>
  );
}

function PromoLine({ promo }: { promo: PromoRow }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const act = useAction(async () => {
    await v4TogglePromoFn({ data: { id: promo.id, active: !promo.active } });
    await router.invalidate();
  });
  const discount =
    promo.kind === "percent"
      ? `${promo.value}%`
      : `${(promo.value / 100).toFixed(2)} ${promo.currency ?? ""}`.trim();
  const until = promo.expiresAt
    ? new Date(promo.expiresAt).toLocaleDateString(intlLocale(shop.locale))
    : null;
  const details = [
    `${t("promoUsed")}: ${promo.used}${promo.maxUses ? ` / ${promo.maxUses}` : ""}`,
    promo.oncePerBuyer ? t("promoOnce") : null,
    until ? `${t("promoExpires").split(" (")[0]}: ${until}` : null,
    promo.active ? null : t("promoInactive"),
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 last:border-b-0">
      <span>
        <b>{promo.code}</b> — {discount}
        <br />
        <span className="text-muted">{details.join(" · ")}</span>
      </span>
      {canEdit(shop.role) ? (
        <button
          type="button"
          className="btn-secondary"
          disabled={act.busy}
          onClick={() => void act.run().catch(() => {})}
        >
          {promo.active ? t("promoOff") : t("promoOn")}
        </button>
      ) : null}
    </li>
  );
}
