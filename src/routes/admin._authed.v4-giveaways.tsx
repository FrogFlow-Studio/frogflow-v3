import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import {
  v4CloseGiveawayFn,
  v4DrawGiveawayFn,
  v4GiveawaysFn,
  v4RerollGiveawayFn,
  v4SaveGiveawayFn,
} from "@/app/admin/v4-giveaways.functions";
import type { V4GiveawayRow } from "@/app/admin/v4-giveaways.server";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, PageTitle, useAction } from "@/app/ui";
import { canEdit } from "@/core/auth/roles";
import { panelT } from "@/v4/screens/panel-texts";

/**
 * «Розыгрыши (v4)» (092): новый розыгрыш и правка открытого, ссылка участия,
 * закрыть приём, выбрать победителей, заменить победителя с причиной.
 */
export const Route = createFileRoute("/admin/_authed/v4-giveaways")({
  beforeLoad: ({ context }) => {
    if (!context.shop.modules.giveaways)
      throw redirect({ to: "/admin/locked/$module", params: { module: "giveaways" } });
  },
  loader: () => v4GiveawaysFn(),
  component: V4GiveawaysPage,
});

function V4GiveawaysPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  return (
    <>
      <PageTitle title={t("gwTitle")} subtitle={t("gwSubtitle")} />
      {view.state === "not_connected" ? (
        <Empty>{t("notConnected")}</Empty>
      ) : view.state === "no_shop" ? (
        <Empty>{t("noShop")}</Empty>
      ) : (
        <>
          {canEdit(shop.role) ? <GiveawayForm /> : null}
          {view.rows.length === 0 ? (
            <Empty>{t("gwNone")}</Empty>
          ) : (
            <div className="space-y-4">
              {view.rows.map((g) => (
                <GiveawayCard key={g.id} g={g} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

const inWeek = () => {
  const d = new Date(Date.now() + 7 * 86_400_000);
  return d.toISOString().slice(0, 10);
};

function GiveawayForm({ g, onDone }: { g?: V4GiveawayRow; onDone?: () => void }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [title, setTitle] = useState(g?.title ?? "");
  const [prize, setPrize] = useState(g?.prize ?? "");
  const [conditions, setConditions] = useState(g?.conditions ?? "");
  const [ends, setEnds] = useState(g ? g.endsAt.slice(0, 10) : inWeek());
  const [winners, setWinners] = useState(String(g?.winners ?? 1));
  const [requirePaid, setRequirePaid] = useState(g?.requirePaid ?? false);
  const [excludeBlocked, setExcludeBlocked] = useState(g?.excludeBlocked ?? true);
  const [excludeStaff, setExcludeStaff] = useState(g?.excludeStaff ?? true);
  const [percent, setPercent] = useState(String(g?.prizePromoPercent ?? 0));
  const [days, setDays] = useState(String(g?.promoDays ?? 30));
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4SaveGiveawayFn({
      data: {
        id: g?.id ?? null,
        rev: g?.rev ?? null,
        title,
        prize,
        conditions,
        endsAt: new Date(`${ends}T23:59:59`).toISOString(),
        winners: Number(winners),
        requirePaid,
        excludeBlocked,
        excludeStaff,
        prizePromoPercent: Number(percent) || 0,
        promoDays: Number(days) || 30,
      },
    });
    if (r.ok) {
      setNote(t("gwSaved"));
      if (!g) {
        setTitle("");
        setPrize("");
        setConditions("");
      }
      await router.invalidate();
      onDone?.();
    } else setNote(r.reason === "stale" ? t("gwStale") : t("gwBad"));
  });
  const form = (
    <form
      className="flex flex-wrap items-end gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => setNote(t("gwBad")));
      }}
    >
      <label className="flex flex-col gap-1">
        {t("gwName")}
        <input
          className="input w-48"
          required
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        {t("gwPrize")}
        <input
          className="input w-56"
          required
          maxLength={300}
          value={prize}
          onChange={(e) => setPrize(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        {t("gwEnds")}
        <input
          className="input"
          type="date"
          required
          value={ends}
          onChange={(e) => setEnds(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        {t("gwWinners")}
        <input
          className="input w-20"
          inputMode="numeric"
          required
          value={winners}
          onChange={(e) => setWinners(e.target.value)}
        />
      </label>
      <label className="flex w-full flex-col gap-1">
        {t("gwConditions")}
        <textarea
          className="input"
          rows={2}
          maxLength={1000}
          value={conditions}
          onChange={(e) => setConditions(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        {t("gwPromoPercent")}
        <input
          className="input w-24"
          inputMode="numeric"
          value={percent}
          onChange={(e) => setPercent(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        {t("gwPromoDays")}
        <input
          className="input w-24"
          inputMode="numeric"
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={requirePaid}
          onChange={(e) => setRequirePaid(e.target.checked)}
        />
        {t("gwRequirePaid")}
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={excludeBlocked}
          onChange={(e) => setExcludeBlocked(e.target.checked)}
        />
        {t("gwExcludeBlocked")}
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={excludeStaff}
          onChange={(e) => setExcludeStaff(e.target.checked)}
        />
        {t("gwExcludeStaff")}
      </label>
      <button type="submit" className="btn-primary" disabled={act.busy}>
        {t("gwSave")}
      </button>
      {note ? <span className="text-muted">{note}</span> : null}
    </form>
  );
  if (g) return form;
  return (
    <div className="mb-4">
      <Card title={t("gwNew")}>{form}</Card>
    </div>
  );
}

function GiveawayCard({ g }: { g: V4GiveawayRow }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const edit = canEdit(shop.role);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const close = useAction(async () => {
    await v4CloseGiveawayFn({ data: { id: g.id } });
    await router.invalidate();
  });
  const draw = useAction(async () => {
    const r = await v4DrawGiveawayFn({ data: { id: g.id } });
    if (!r.ok) setNote(r.code === "giveaway_open" ? t("gwDrawOpen") : t("gwBad"));
    await router.invalidate();
  });
  const status =
    g.status === "open" ? t("gwOpen") : g.status === "closed" ? t("gwClosed") : t("gwDrawn");
  const until = new Date(g.endsAt).toLocaleDateString(intlLocale(shop.locale));
  const names = new Map(g.winnerNames.map((w) => [w.id, w.name]));
  return (
    <Card title={`${g.title} — ${status}`}>
      <div className="space-y-2 text-sm">
        <p>
          {t("gwPrize")}: {g.prize}
          <br />
          <span className="text-muted">
            {t("gwEnds")}: {until} · {t("gwWinners")}: {g.winners} · {t("gwEntries")}: {g.entries}
          </span>
        </p>
        {g.conditions ? <p className="whitespace-pre-wrap">{g.conditions}</p> : null}
        <p>
          {t("gwLink")}:{" "}
          {g.link ? (
            <code className="break-all">{g.link}</code>
          ) : (
            <span className="text-muted">{t("gwNoLink")}</span>
          )}
        </p>
        <p>
          {t("gwPage")}:{" "}
          <a
            className="break-all text-accent underline"
            href={g.page}
            target="_blank"
            rel="noreferrer"
          >
            {g.page}
          </a>
        </p>
        {edit && g.status === "open" ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => setEditing(!editing)}>
              {t("gwEdit")}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={close.busy}
              onClick={() => void close.run().catch(() => {})}
            >
              {t("gwClose")}
            </button>
          </div>
        ) : null}
        {editing ? <GiveawayForm g={g} onDone={() => setEditing(false)} /> : null}
        {edit && g.status !== "drawn" ? (
          <button
            type="button"
            className="btn-primary"
            disabled={draw.busy}
            onClick={() => void draw.run().catch(() => setNote(t("gwBad")))}
          >
            {t("gwDraw")}
          </button>
        ) : null}
        {note ? <p className="text-muted">{note}</p> : null}
        {g.result ? (
          <div className="space-y-1">
            <b>{t("gwWinnersList")}</b>
            {g.result.winners.length === 0 ? (
              <p className="text-muted">{t("gwNoWinners")}</p>
            ) : (
              <ol className="list-decimal pl-5">
                {g.result.winners.map((id) => (
                  <WinnerLine
                    key={id}
                    giveawayId={g.id}
                    buyerId={id}
                    name={names.get(id) ?? null}
                    edit={edit}
                  />
                ))}
              </ol>
            )}
            {g.result.rerolls.length > 0 ? (
              <p className="text-muted">
                {t("gwRerolls")}:{" "}
                {g.result.rerolls
                  .map(
                    (r) =>
                      `${names.get(r.replaced) ?? r.replaced.slice(0, 8)} → ${r.by ? (names.get(r.by) ?? r.by.slice(0, 8)) : "—"} (${r.reason})`,
                  )
                  .join("; ")}
              </p>
            ) : null}
            <p className="break-all text-xs text-muted">
              {t("gwProof")
                .replace("{seed}", g.result.seed)
                .replace("{hash}", g.result.listHash)
                .replace("{eligible}", String(g.result.eligible))
                .replace("{entered}", String(g.result.entered))}
            </p>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function WinnerLine(props: {
  giveawayId: string;
  buyerId: string;
  name: string | null;
  edit: boolean;
}) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4RerollGiveawayFn({
      data: { id: props.giveawayId, buyerId: props.buyerId, reason },
    });
    if (r.ok && r.replacement === null) setNote(t("gwRerollNone"));
    if (!r.ok) setNote(t("gwBad"));
    setOpen(false);
    await router.invalidate();
  });
  return (
    <li>
      {props.name ?? props.buyerId.slice(0, 8)}{" "}
      {props.edit ? (
        <button type="button" className="btn-secondary" onClick={() => setOpen(!open)}>
          {t("gwReroll")}
        </button>
      ) : null}
      {open ? (
        <form
          className="mt-1 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setNote(t("gwBad")));
          }}
        >
          <label className="flex flex-col gap-1">
            {t("gwRerollReason")}
            <input
              className="input w-64"
              required
              minLength={3}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-primary" disabled={act.busy}>
            {t("gwReroll")}
          </button>
        </form>
      ) : null}
      {note ? <span className="text-muted"> {note}</span> : null}
    </li>
  );
}
