import { useEffect, useState } from "react";
import { Card, ErrorBox, Field, useAction } from "@/app/ui";
import { v4CrmFn, v4RetryCrmFn, v4SaveCrmFn, v4TestCrmFn } from "@/app/admin/v4-crm.functions";
import { adminT, intlLocale, type AdminT } from "@/app/i18n/admin";
import { roleAllows } from "@/core/auth/roles";
import { HelpTip } from "@/app/admin/help-panel";
import type { CrmLogRow } from "@/v4/core/crm";
import { settingsRoute } from "./route";

type View = Awaited<ReturnType<typeof v4CrmFn>>;

/**
 * CRM и Google Таблицы магазина на v4 (128): события заказа POST-запросом на адрес
 * продавца, журнал последних 50 событий с ручным повтором.
 */
export function V4CrmCard() {
  const { shop } = settingsRoute.useRouteContext();
  const t = adminT(shop.locale);
  const [d, setD] = useState<View | null>(null);
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const load = useAction(async (fresh?: boolean) => {
    const r = await v4CrmFn();
    setD(r);
    if (fresh) {
      setUrl(r.hook.url);
      setEvents(r.hook.events);
    }
  });
  useEffect(() => {
    void load.run(true).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const owner = roleAllows(shop.role, "admin");
  const save = useAction(async () => {
    await v4SaveCrmFn({ data: { url, secret: secret ? secret : null, events } });
    setSecret("");
    await load.run();
    setNote(t("settings.saved"));
  });
  const test = useAction(async () => {
    const r = await v4TestCrmFn();
    await load.run();
    setNote(
      r.ok
        ? t("settings.crm.testOk", { status: r.status })
        : t("settings.crm.testFail", { error: r.error }),
    );
  });
  const retry = useAction(async (id: string) => {
    await v4RetryCrmFn({ data: { id } });
    await load.run();
    setNote(t("crmlog.retried"));
  });
  if (!d)
    return (
      <Card title={t("settings.crm.title")}>
        {load.error ? <ErrorBox error={load.error} /> : "…"}
      </Card>
    );
  return (
    <Card title={t("settings.crm.title")} className="lg:col-span-2">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setNote(null);
          void save.run().catch(() => {});
        }}
      >
        <p className="text-sm text-muted">{t("settings.crm.intro")}</p>
        <Field
          label={t("settings.crm.url")}
          help={<HelpTip article="settings-advanced" anchor="crm" />}
          hint={t("settings.crm.urlHint")}
        >
          <input
            className="input"
            value={url}
            disabled={!owner}
            placeholder="https://script.google.com/macros/s/…/exec"
            onChange={(e) => setUrl(e.target.value)}
          />
        </Field>
        <Field
          label={t("settings.crm.secret")}
          hint={d.hook.hasSecret ? t("settings.crm.secretSet") : t("settings.crm.secretHint")}
        >
          <input
            className="input"
            type="password"
            value={secret}
            disabled={!owner}
            onChange={(e) => setSecret(e.target.value)}
          />
        </Field>
        <Field label={t("settings.crm.events")}>
          <div className="grid gap-1 sm:grid-cols-3">
            {d.all.map((ev) => (
              <label key={ev} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={!owner}
                  checked={events.includes(ev)}
                  onChange={(e) =>
                    setEvents((x) => (e.target.checked ? [...x, ev] : x.filter((y) => y !== ev)))
                  }
                />
                {t(`settings.crm.event.${ev}` as never)}
              </label>
            ))}
          </div>
        </Field>
        {owner && (
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-primary" disabled={save.busy}>
              {t("common.save")}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={test.busy || !d.hook.url}
              onClick={() => {
                setNote(null);
                void test.run().catch(() => {});
              }}
            >
              {t("settings.crm.test")}
            </button>
            {note && <span className="text-sm text-muted">{note}</span>}
          </div>
        )}
        <ErrorBox error={save.error ?? test.error ?? retry.error} />
      </form>
      <DeliveryLog
        rows={d.log}
        t={t}
        locale={shop.locale}
        canRetry={owner && !retry.busy}
        onRetry={(id) => {
          setNote(null);
          void retry.run(id).catch(() => {});
        }}
      />
    </Card>
  );
}

function resultOf(r: CrmLogRow, t: AdminT): string {
  if (r.status === "queued") return t("crmlog.v4.queued");
  if (r.status === "sending") return t("crmlog.v4.sending");
  const base = t(`crmlog.${r.outcome ?? "network"}` as never, { status: r.httpStatus ?? "" });
  if (r.status === "retry") return `${base} · ${t("crmlog.v4.willRetry")}`;
  if (
    r.status === "dead" &&
    (r.outcome === "http" || r.outcome === "notSent") &&
    r.event !== "ping"
  )
    return `${base} · ${t("crmlog.v4.gaveUp")}`;
  return base;
}

function DeliveryLog({
  rows,
  t,
  locale,
  canRetry,
  onRetry,
}: {
  rows: CrmLogRow[];
  t: AdminT;
  locale: Parameters<typeof intlLocale>[0];
  canRetry: boolean;
  onRetry: (id: string) => void;
}) {
  return (
    <div className="mt-6 space-y-2" data-testid="crm-log">
      <h3 className="font-medium">{t("crmlog.title")}</h3>
      <p className="text-sm text-muted">{t("crmlog.v4.hint")}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t("crmlog.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted">
                <th className="pr-3">{t("crmlog.col.when")}</th>
                <th className="pr-3">{t("crmlog.col.event")}</th>
                <th className="pr-3">{t("crmlog.col.order")}</th>
                <th className="pr-3">{t("crmlog.col.result")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="pr-3 whitespace-nowrap">
                    {new Date(r.sentAt ?? r.createdAt).toLocaleString(intlLocale(locale))}
                  </td>
                  <td className="pr-3">
                    {r.event === "ping"
                      ? t("crmlog.event.ping")
                      : t(`settings.crm.event.${r.event}` as never)}
                  </td>
                  <td className="pr-3">{r.orderNo ? `#${r.orderNo}` : "—"}</td>
                  <td
                    className={
                      r.status === "ok" || r.status === "queued" || r.status === "sending"
                        ? "pr-3"
                        : "pr-3 text-red-600"
                    }
                  >
                    {resultOf(r, t)}
                  </td>
                  <td>
                    {r.canRetry && (
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={!canRetry}
                        title={t("crmlog.retryHint")}
                        onClick={() => onRetry(r.id)}
                      >
                        {t("crmlog.retry")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
