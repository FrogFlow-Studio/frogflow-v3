import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import {
  v4AnnounceLimitedOfferFn,
  v4SaveLimitedOfferFn,
  v4StopLimitedOfferFn,
} from "@/app/admin/v4-offers.functions";
import type { V4OffersView } from "@/app/admin/v4-offers.server";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, useAction } from "@/app/ui";
import { canEdit, type AdminRole } from "@/core/auth/roles";
import { panelT } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";

/** «Ограниченные предложения» (132, модуль limited_offers): запустить и остановить акцию. */
export function V4OffersCard({
  view,
  lang,
  role,
}: {
  view: Extract<V4OffersView, { state: "ready" }>;
  lang: SellerLang;
  role: AdminRole;
}) {
  const t = panelT(lang);
  const loc = intlLocale(lang);
  const router = useRouter();
  const editable = canEdit(role);
  const [productId, setProductId] = useState(view.products[0]?.id ?? "");
  const [percent, setPercent] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [ends, setEnds] = useState("");
  const [limit, setLimit] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const save = useAction(async () => {
    const pct = Number(percent);
    const price = Number(newPrice.replace(",", "."));
    const end = ends ? new Date(ends) : null;
    const lim = limit.trim() ? Number(limit) : null;
    const usePct = percent.trim() !== "";
    if (
      !productId ||
      !end ||
      Number.isNaN(end.getTime()) ||
      (usePct
        ? !Number.isInteger(pct) || pct < 1 || pct > 99
        : !(price >= 0) || !newPrice.trim()) ||
      (lim != null && (!Number.isInteger(lim) || lim < 1))
    ) {
      setNote(t("loBad"));
      return;
    }
    const r = await v4SaveLimitedOfferFn({
      data: {
        productId,
        percent: usePct ? pct : null,
        newPriceMinor: usePct ? null : Math.round(price * 100),
        startsAt: null,
        endsAt: end.toISOString(),
        limit: lim,
        title: null,
      },
    });
    if (r.ok) {
      setNote(t("loSaved"));
      setPercent("");
      setNewPrice("");
      setLimit("");
      await router.invalidate();
    } else setNote(t("loBad"));
  });
  return (
    <div className="mb-4">
      <Card title={t("loTitle")}>
        <p className="mb-2 text-sm text-muted">{t("loHint")}</p>
        {editable && view.products.length > 0 ? (
          <form
            className="mb-3 flex flex-wrap items-end gap-2 text-sm"
            aria-label={t("loTitle")}
            onSubmit={(e) => {
              e.preventDefault();
              void save.run().catch(() => setNote(t("loBad")));
            }}
          >
            <select
              className="input max-w-[14rem]"
              aria-label={t("loProduct")}
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
            >
              {view.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            <input
              className="input w-24"
              aria-label={t("loPercent")}
              placeholder={t("loPercent")}
              inputMode="numeric"
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
            />
            <input
              className="input w-32"
              aria-label={t("loNewPrice")}
              placeholder={t("loNewPrice")}
              inputMode="decimal"
              disabled={percent.trim() !== ""}
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
            />
            <input
              className="input"
              type="datetime-local"
              aria-label={t("loEnds")}
              value={ends}
              onChange={(e) => setEnds(e.target.value)}
            />
            <input
              className="input w-36"
              aria-label={t("loLimit")}
              placeholder={t("loLimit")}
              inputMode="numeric"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
            <button type="submit" className="btn-primary" disabled={save.busy}>
              {t("loCreate")}
            </button>
            {note ? <span role="status">{note}</span> : null}
          </form>
        ) : null}
        {view.offers.length === 0 ? (
          <Empty>{t("loNone")}</Empty>
        ) : (
          <ul className="space-y-2 text-sm">
            {view.offers.map((o) => (
              <OfferLine key={o.id} o={o} lang={lang} editable={editable} loc={loc} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function OfferLine({
  o,
  lang,
  editable,
  loc,
}: {
  o: Extract<V4OffersView, { state: "ready" }>["offers"][number];
  lang: SellerLang;
  editable: boolean;
  loc: string;
}) {
  const t = panelT(lang);
  const router = useRouter();
  const stop = useAction(async () => {
    await v4StopLimitedOfferFn({ data: { id: o.id } });
    await router.invalidate();
  });
  const [note, setNote] = useState<string | null>(null);
  const announce = useAction(async () => {
    if (!window.confirm(t("loAnnounceAsk"))) return;
    const r = await v4AnnounceLimitedOfferFn({ data: { id: o.id } });
    if (r.ok) setNote(t("loAnnounced").replace("{n}", String(r.value)));
    else setNote(r.code === "offer_announced" ? t("loAnnounceAgain") : t("loAnnounceOver"));
    await router.invalidate();
  });
  const price =
    o.newPriceMinor != null
      ? ` (${(o.newPriceMinor / 100).toLocaleString(loc)} ${o.currency})`
      : "";
  return (
    <li className="flex flex-wrap items-center gap-2">
      <span>
        {o.productTitle} · −{o.percent}%{price} · {t("loEnds").toLowerCase()}{" "}
        {new Date(o.endsAt).toLocaleString(loc)} · {t("loSold")} {o.sold}
        {o.limit != null ? `/${o.limit}` : ""} · {o.live ? t("loLive") : t("loOver")}
        {o.announcedAt
          ? ` · ${t("loAnnounced").replace("{n}", String(o.announcedCount ?? 0))}, ${new Date(o.announcedAt).toLocaleString(loc)}`
          : ""}
        {o.remindedAt ? ` · ${t("loReminded")}` : ""}
      </span>
      {editable && o.live && !o.announcedAt ? (
        <button
          type="button"
          className="btn-secondary"
          disabled={announce.busy}
          onClick={() => void announce.run().catch(() => {})}
        >
          {t("loAnnounce")}
        </button>
      ) : null}
      {editable && o.live ? (
        <button
          type="button"
          className="btn-secondary"
          disabled={stop.busy}
          onClick={() => void stop.run().catch(() => {})}
        >
          {t("loStop")}
        </button>
      ) : null}
      {note ? <span className="text-sm text-muted">{note}</span> : null}
    </li>
  );
}
