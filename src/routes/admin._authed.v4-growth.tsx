import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4BroadcastFn, v4FunnelsFn } from "@/app/admin/v4-funnels.functions";
import { Card, Empty, ErrorBox, PageTitle, useAction } from "@/app/ui";
import { canEdit } from "@/core/auth/roles";
import { panelT } from "@/v4/screens/panel-texts";

/**
 * «Рост»: рассылки и шаги воронки. Промокоды остаются в этом разделе.
 * Скорость ответа здесь не считается — она на «Разговорах».
 */
export const Route = createFileRoute("/admin/_authed/v4-growth")({
  loader: () => v4FunnelsFn(),
  component: V4GrowthPage,
});

function money(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

function V4GrowthPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  return (
    <>
      <PageTitle title={t("growthTitle")} subtitle={t("growthSubtitle")} />
      {view.state === "not_connected" ? (
        <Empty>{t("notConnected")}</Empty>
      ) : (
        <>
          <Card title={t("growthSales")}>
            {view.sales.length === 0 ? (
              <Empty>{t("growthNoSales")}</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {view.sales.map((s) => (
                  <li key={s.currency}>{money(s.amountMinor, s.currency)}</li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-sm">
              {t("growthWrote")
                .replace("{paid}", String(view.paid))
                .replace("{wrote}", String(view.wrote))}
            </p>
          </Card>
          <Card title={t("growthTitle")}>
            {view.funnels.length === 0 ? (
              <Empty>{t("funnelNone")}</Empty>
            ) : (
              <ul className="space-y-3 text-sm">
                {view.funnels.map((f) => (
                  <li key={f.id}>
                    <p>
                      {f.name} · {f.trigger}
                    </p>
                    <p className="text-muted">
                      {t("funnelSteps")}: {f.steps.length === 0 ? "—" : f.steps.join(", ")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {canEdit(shop.role) ? <Broadcast funnels={view.funnels} /> : null}
          </Card>
          <p className="mt-4 text-sm">
            <Link to="/admin/v4-promos" className="underline">
              {t("promosStay")}
            </Link>
          </p>
        </>
      )}
    </>
  );
}

function Broadcast({ funnels }: { funnels: { id: string; name: string; trigger: string }[] }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [funnelId, setFunnelId] = useState(funnels[0]?.id ?? "");
  const [runId, setRunId] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const id = runId.trim().length >= 8 ? runId.trim() : crypto.randomUUID();
    const r = await v4BroadcastFn({ data: { funnelId, runId: id } });
    setNote(r.ok ? `${r.sent}` : r.code);
    await router.invalidate();
  });
  const broadcasts = funnels.filter(
    (f) => f.trigger === "broadcast" || f.trigger.startsWith("broadcast:"),
  );
  if (!broadcasts.length) return null;
  return (
    <form
      className="mt-3 flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <select
        className="input"
        aria-label={t("broadcastSend")}
        value={funnelId}
        onChange={(e) => setFunnelId(e.target.value)}
      >
        {broadcasts.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
      <input
        className="input"
        value={runId}
        placeholder={t("broadcastRun")}
        aria-label={t("broadcastRun")}
        onChange={(e) => setRunId(e.target.value)}
      />
      <button type="submit" className="btn-primary" disabled={act.busy || !funnelId}>
        {t("broadcastSend")}
      </button>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </form>
  );
}
