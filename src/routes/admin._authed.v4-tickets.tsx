import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import {
  v4SetTicketOverdueFn,
  v4TicketHistoryFn,
  v4TicketsFn,
  v4UpdateTicketFn,
} from "@/app/admin/v4-tickets.functions";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, PageTitle, useAction } from "@/app/ui";
import { canEdit } from "@/core/auth/roles";
import type { TicketEvent, TicketRow, TicketStatus } from "@/v4/core/tickets";
import { panelT, type PanelKey } from "@/v4/screens/panel-texts";

/** «Обращения (v4)» (127): статус, ответственный, заметка и история обращений. */
const searchSchema = z.object({
  status: z.enum(["open", "waiting", "closed"]).optional().catch(undefined),
  page: z.number().int().min(0).max(10_000).optional().catch(undefined),
});

export const Route = createFileRoute("/admin/_authed/v4-tickets")({
  validateSearch: searchSchema,
  beforeLoad: ({ context }) => {
    if (!context.shop.modules.helpdesk)
      throw redirect({ to: "/admin/locked/$module", params: { module: "helpdesk" } });
  },
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) =>
    v4TicketsFn({ data: { status: deps.status ?? null, page: deps.page ?? 0 } }),
  component: V4TicketsPage,
});

const STATUS_KEY = { open: "tkOpen", waiting: "tkWaiting", closed: "tkClosed" } as const;

const EVENT_KEY: Record<string, PanelKey | undefined> = {
  opened: "tkEvOpened",
  repeated: "tkEvRepeated",
  status: "tkEvStatus",
  assignee: "tkEvAssignee",
  note: "tkEvNote",
  rated: "tkEvRated",
  overdue: "tkEvOverdue",
};

function V4TicketsPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  if (view.state === "no_shop")
    return (
      <>
        <PageTitle title={t("tkTitle")} subtitle={t("tkSubtitle")} />
        <Empty>{t("noShop")}</Empty>
      </>
    );
  const filters: { status: TicketStatus | undefined; label: string }[] = [
    { status: undefined, label: t("tkActive") },
    { status: "open", label: t("tkOpen") },
    { status: "waiting", label: t("tkWaiting") },
    { status: "closed", label: t("tkClosed") },
  ];
  return (
    <>
      <PageTitle title={t("tkTitle")} subtitle={t("tkSubtitle")} />
      <OverdueCard hours={view.overdueHours} />
      <div className="mb-4 flex flex-wrap gap-2">
        {filters.map((f) => (
          <Link
            key={f.label}
            to="/admin/v4-tickets"
            search={f.status ? { status: f.status } : {}}
            className={(view.status ?? undefined) === f.status ? "btn-primary" : "btn-secondary"}
          >
            {f.label}
          </Link>
        ))}
      </div>
      {view.rows.length === 0 ? (
        <Empty>{t("tkNone")}</Empty>
      ) : (
        <div className="space-y-3">
          {view.rows.map((r) => (
            <TicketCard key={`${r.id}:${r.rev}`} r={r} />
          ))}
        </div>
      )}
      <div className="mt-2 flex gap-3 text-sm">
        {view.page > 0 ? (
          <Link
            to="/admin/v4-tickets"
            search={{ ...(view.status ? { status: view.status } : {}), page: view.page - 1 }}
          >
            {t("tkBack")}
          </Link>
        ) : null}
        {view.more ? (
          <Link
            to="/admin/v4-tickets"
            search={{ ...(view.status ? { status: view.status } : {}), page: view.page + 1 }}
          >
            {t("tkMore")}
          </Link>
        ) : null}
      </div>
    </>
  );
}

function TicketCard({ r }: { r: TicketRow }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const loc = intlLocale(shop.locale);
  const router = useRouter();
  const editable = canEdit(shop.role);
  const [status, setStatus] = useState<TicketStatus>(r.status);
  const [assignee, setAssignee] = useState(r.assignee ?? "");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<TicketEvent[] | null>(null);
  const waiting = r.status !== "closed" && r.lastIn && (!r.lastOut || r.lastOut < r.lastIn);
  const save = useAction(async () => {
    const res = await v4UpdateTicketFn({
      data: {
        ticketId: r.id,
        rev: r.rev,
        status,
        assignee: assignee.trim() || null,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
    });
    if (res.ok) {
      setMsg(t("tkSaved"));
      await router.invalidate();
    } else setMsg(res.code === "ticket_other_open" ? t("tkOtherOpen") : t("tkStale"));
  });
  const loadHistory = useAction(async () => {
    setHistory(await v4TicketHistoryFn({ data: { ticketId: r.id } }));
  });
  return (
    <Card title={`№${r.no} · ${r.buyerName ?? "—"}`}>
      <p className="text-sm text-muted">
        {new Date(r.createdAt).toLocaleString(loc)} · {t(STATUS_KEY[r.status])}
        {r.assignee ? ` · ${r.assignee}` : ""}
        {r.rating != null ? ` · ${t("tkRating")}: ${r.rating}/5` : ""}
        {waiting ? ` · ${t("tkWaitingSince")}` : ""}
      </p>
      {r.subject ? <p className="mt-1 text-sm">{r.subject}</p> : null}
      {editable ? (
        <form
          className="mt-2 flex flex-wrap items-end gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void save.run().catch(() => setMsg(t("tkStale")));
          }}
        >
          <select
            className="input"
            aria-label={`№${r.no}`}
            value={status}
            onChange={(e) => setStatus(e.target.value as TicketStatus)}
          >
            {(["open", "waiting", "closed"] as const).map((s) => (
              <option key={s} value={s}>
                {t(STATUS_KEY[s])}
              </option>
            ))}
          </select>
          <input
            className="input w-40"
            maxLength={80}
            placeholder={t("tkAssignee")}
            aria-label={`${t("tkAssignee")} №${r.no}`}
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
          />
          <input
            className="input w-56"
            maxLength={1000}
            placeholder={t("tkNote")}
            aria-label={`${t("tkNote")} №${r.no}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button type="submit" className="btn-primary" disabled={save.busy}>
            {t("tkSave")}
          </button>
          {msg ? <span>{msg}</span> : null}
        </form>
      ) : null}
      <button
        type="button"
        className="btn-secondary mt-2 text-sm"
        disabled={loadHistory.busy}
        onClick={() => void loadHistory.run()}
      >
        {t("tkHistory")}
      </button>
      {history ? (
        <ul className="mt-2 space-y-1 text-sm text-muted">
          {history.map((e, i) => (
            <li key={i}>
              {new Date(e.at).toLocaleString(loc)} · {e.by} ·{" "}
              {EVENT_KEY[e.kind] ? t(EVENT_KEY[e.kind]!) : e.kind}
              {e.value
                ? `: ${e.kind === "status" && e.value in STATUS_KEY ? t(STATUS_KEY[e.value as TicketStatus]) : e.value}`
                : ""}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function OverdueCard({ hours }: { hours: number }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const editable = canEdit(shop.role);
  const [value, setValue] = useState(String(hours));
  const [msg, setMsg] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4SetTicketOverdueFn({ data: { hours: Number(value) } });
    setMsg(r.ok ? t("tkSaved") : t("tkStale"));
    await router.invalidate();
  });
  return (
    <div className="mb-4">
      <Card title={t("tkOverdue")}>
        <form
          className="flex flex-wrap items-end gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setMsg(t("tkStale")));
          }}
        >
          <select
            className="input"
            aria-label={t("tkOverdue")}
            disabled={!editable}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          >
            {[0, 1, 2, 4, 8, 24].map((h) => (
              <option key={h} value={h}>
                {h === 0 ? t("tkOverdueOff") : `${h} ${t("tkHours")}`}
              </option>
            ))}
          </select>
          {editable ? (
            <button type="submit" className="btn-primary" disabled={act.busy}>
              {t("tkSave")}
            </button>
          ) : null}
          {msg ? <span>{msg}</span> : null}
        </form>
      </Card>
    </div>
  );
}
