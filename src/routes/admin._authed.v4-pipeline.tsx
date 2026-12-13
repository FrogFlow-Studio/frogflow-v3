import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4MoveLeadFn, v4PipelineFn, v4SaveLeadFn } from "@/app/admin/v4-pipeline.functions";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, PageTitle, useAction } from "@/app/ui";
import { canEdit } from "@/core/auth/roles";
import { PIPELINE_STAGES, type BoardCard, type PipelineStage } from "@/v4/core/pipeline";
import { panelT, type PanelKey } from "@/v4/screens/panel-texts";

/** «Воронка (v4)» (131): заказы по оплате и выдаче, заявки — этап ведёт продавец. */
export const Route = createFileRoute("/admin/_authed/v4-pipeline")({
  beforeLoad: ({ context }) => {
    if (!context.shop.modules.crm_pipeline)
      throw redirect({ to: "/admin/locked/$module", params: { module: "crm_pipeline" } });
  },
  loader: () => v4PipelineFn(),
  component: V4PipelinePage,
});

const STAGE_KEY: Record<PipelineStage, PanelKey> = {
  new: "plNew",
  in_progress: "plWorking",
  awaiting_payment: "plAwaiting",
  paid: "plPaid",
  won: "plWon",
  lost: "plLost",
};

const SOURCE_KEY: Record<string, PanelKey | undefined> = {
  handoff: "plSrcHandoff",
  manual: "plSrcManual",
  migration: "plSrcMigration",
};

function money(minor: number | null, currency: string | null, loc: string) {
  if (minor == null) return null;
  return `${(minor / 100).toLocaleString(loc, { maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ""}`;
}

function V4PipelinePage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  if (view.state === "no_shop")
    return (
      <>
        <PageTitle title={t("plTitle")} subtitle={t("plSubtitle")} />
        <Empty>{t("noShop")}</Empty>
      </>
    );
  return (
    <>
      <PageTitle title={t("plTitle")} subtitle={t("plSubtitle")} />
      {canEdit(shop.role) ? <NewLead /> : null}
      {view.ordersMore ? <p className="mb-3 text-sm text-muted">{t("plOrdersMore")}</p> : null}
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        {view.columns.map((col) => (
          <section key={col.stage} aria-label={t(STAGE_KEY[col.stage])} className="space-y-2">
            <h2 className="font-semibold">
              {t(STAGE_KEY[col.stage])} · {col.cards.length}
            </h2>
            {col.cards.length === 0 ? (
              <p className="text-sm text-muted">{t("plEmpty")}</p>
            ) : (
              col.cards.map((c) => (
                <BoardItem
                  key={c.kind === "order" ? `o:${c.orderId}` : `l:${c.id}:${c.rev}`}
                  c={c}
                />
              ))
            )}
          </section>
        ))}
      </div>
    </>
  );
}

function BoardItem({ c }: { c: BoardCard }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const loc = intlLocale(shop.locale);
  if (c.kind === "order")
    return (
      <Card title={`${t("plOrder")} №${c.no}`}>
        <p className="text-sm">
          {c.buyerName ?? "—"} · {money(c.totalMinor, c.currency, loc)}
        </p>
        <p className="text-xs text-muted">{new Date(c.createdAt).toLocaleDateString(loc)}</p>
        <Link to="/admin/v4-orders" search={{ no: c.no }} className="text-sm">
          {t("plOrder")} →
        </Link>
      </Card>
    );
  return <LeadItem c={c} />;
}

function LeadItem({ c }: { c: Extract<BoardCard, { kind: "lead" }> }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const loc = intlLocale(shop.locale);
  const router = useRouter();
  const [stage, setStage] = useState<PipelineStage>(c.stage);
  const [msg, setMsg] = useState<string | null>(null);
  const title = c.name || c.buyerName || c.contact || "—";
  const move = useAction(async () => {
    const r = await v4MoveLeadFn({ data: { id: c.id, rev: c.rev, stage } });
    if (r.ok && r.value !== "stale") {
      setMsg(t("plSaved"));
      await router.invalidate();
    } else setMsg(!r.ok && r.code === "lead_other_open" ? t("plOtherOpen") : t("plStale"));
  });
  const src = SOURCE_KEY[c.source];
  return (
    <Card title={`${t("plLead")} · ${title}`}>
      <p className="text-sm">
        {[c.contact || null, money(c.amountMinor, c.currency, loc), c.owner]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {c.note ? <p className="whitespace-pre-line text-sm text-muted">{c.note}</p> : null}
      <p className="text-xs text-muted">
        {new Date(c.createdAt).toLocaleDateString(loc)}
        {src ? ` · ${t(src)}` : ""}
      </p>
      {canEdit(shop.role) ? (
        <form
          className="mt-2 flex flex-wrap items-center gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void move.run().catch(() => setMsg(t("plStale")));
          }}
        >
          <select
            className="input"
            aria-label={`${t("plStage")}: ${title}`}
            value={stage}
            onChange={(e) => setStage(e.target.value as PipelineStage)}
          >
            {PIPELINE_STAGES.map((s) => (
              <option key={s} value={s}>
                {t(STAGE_KEY[s])}
              </option>
            ))}
          </select>
          <button type="submit" className="btn-secondary" disabled={move.busy || stage === c.stage}>
            {t("plMove")}
          </button>
          {msg ? <span role="status">{msg}</span> : null}
        </form>
      ) : null}
    </Card>
  );
}

function NewLead() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("");
  const [note, setNote] = useState("");
  const [owner, setOwner] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const act = useAction(async () => {
    const sum = Number(amount.replace(",", "."));
    const r = await v4SaveLeadFn({
      data: {
        id: null,
        rev: null,
        name,
        contact,
        amountMinor: amount.trim() && sum > 0 ? Math.round(sum * 100) : null,
        currency: /^[A-Za-z]{3}$/.test(currency.trim()) ? currency.trim() : null,
        note: note.trim() || null,
        owner: owner.trim() || null,
      },
    });
    if (r.ok) {
      setMsg(t("plSaved"));
      setName("");
      setContact("");
      setAmount("");
      setNote("");
      await router.invalidate();
    } else setMsg(r.code === "lead_empty" ? t("plEmptyLead") : t("plStale"));
  });
  return (
    <div className="mb-4">
      <Card title={t("plAdd")}>
        <form
          className="flex flex-wrap items-end gap-2 text-sm"
          aria-label={t("plAdd")}
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setMsg(t("plStale")));
          }}
        >
          {(
            [
              ["plName", name, setName, 120, "w-40"],
              ["plContact", contact, setContact, 120, "w-40"],
              ["plAmount", amount, setAmount, 16, "w-28"],
              ["plCurrency", currency, setCurrency, 3, "w-20"],
              ["plOwner", owner, setOwner, 80, "w-32"],
              ["plNote", note, setNote, 1000, "w-56"],
            ] as const
          ).map(([k, v, set, max, w]) => (
            <input
              key={k}
              className={`input ${w}`}
              aria-label={t(k)}
              placeholder={t(k)}
              maxLength={max}
              value={v}
              onChange={(e) => set(e.target.value)}
            />
          ))}
          <button type="submit" className="btn-primary" disabled={act.busy}>
            {t("plCreate")}
          </button>
          {msg ? <span role="status">{msg}</span> : null}
        </form>
      </Card>
    </div>
  );
}
