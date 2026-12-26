import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  builderVersionsFn,
  publishBuilderFn,
  renewChecksFn,
  rollbackBuilderFn,
} from "@/app/admin/builder.functions";
import type { BotSpec } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Card, Empty, ErrorBox, useAction } from "@/app/ui";
import { stepTitle, tableTitle } from "./labels";
import type { BuilderView, DraftView, Screen } from "./shared";

type Versions = Awaited<ReturnType<typeof builderVersionsFn>>["versions"];
type Launch = Awaited<ReturnType<typeof publishBuilderFn>>;

export function LaunchTab({
  s,
  view,
  draft,
  spec,
  dirty,
  onFixStep,
  onFixTable,
}: {
  s: Screen;
  view: BuilderView;
  draft: DraftView;
  /** Сохранённое описание: запуск публикует именно его. */
  spec: BotSpec;
  dirty: boolean;
  onFixStep: (id: string) => void;
  onFixTable: () => void;
}) {
  const [versions, setVersions] = useState<Versions>([]);
  const [more, setMore] = useState(false);
  const [done, setDone] = useState<Launch | null>(null);
  const [openCheck, setOpenCheck] = useState<number | null>(null);
  const loadVersions = useAction(async (before?: number) => {
    const r = await builderVersionsFn({ data: before ? { before } : {} });
    setVersions((v) => (before ? [...v, ...r.versions] : r.versions));
    setMore(r.more);
  });
  useEffect(() => {
    void loadVersions.run().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const launch = useAction(async () => {
    if (!window.confirm(s.t("builder.launch.warn", { bot: view.telegram ?? "" }))) return;
    const r = await publishBuilderFn({ data: { draftId: draft.id } });
    setDone(r);
    await s.refresh();
    await loadVersions.run();
  });
  const restore = useAction(async (version: number | null) => {
    const ask =
      version === null
        ? s.t("builder.shopBotConfirm")
        : s.t("builder.restoreConfirm", { n: version });
    if (!window.confirm(ask)) return;
    const r = await rollbackBuilderFn({ data: { version } });
    setDone(r);
    await s.refresh();
  });
  const renew = useAction(async () => {
    await renewChecksFn({ data: { draftId: draft.id } });
    await s.refresh();
  });

  const failed = draft.checks.filter((c) => !c.ok);
  const gaps = draft.blanks.steps.length + draft.blanks.tables.length + draft.lost.length;
  const ready = !gaps && !failed.length && !dirty;
  const already = draft.publishedVersion !== null && draft.publishedVersion === view.liveVersion;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <Card title={ready ? s.t("builder.launch.ready") : s.t("builder.launch.notReady")}>
          <p className="mb-3 text-sm text-muted">{s.t("builder.launch.lead")}</p>
          {dirty && <p className="mb-3 text-sm text-warn">{s.t("builder.launch.unsaved")}</p>}
          {draft.blanks.steps.length + draft.blanks.tables.length > 0 && (
            <div className="mb-3">
              <div className="label">{s.t("builder.launch.blanks")}</div>
              <ul className="space-y-1 text-sm">
                {draft.blanks.steps.map((id) => (
                  <li key={id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{stepTitle(s.t, spec, id, s.locale)}</span>
                    <button
                      type="button"
                      className="btn-ghost text-xs"
                      onClick={() => onFixStep(id)}
                    >
                      {s.t("builder.launch.fix")}
                    </button>
                  </li>
                ))}
                {draft.blanks.tables.map((k) => (
                  <li key={k} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {tableTitle(s.t, k, spec.tables[k]?.label ?? null, s.locale)}
                    </span>
                    <button type="button" className="btn-ghost text-xs" onClick={onFixTable}>
                      {s.t("builder.launch.fix")}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {draft.lost.length > 0 && (
            <div className="mb-3">
              <div className="label">{s.t("builder.launch.lost")}</div>
              <ul className="space-y-1 text-sm">
                {draft.lost.map((id) => (
                  <li key={id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{stepTitle(s.t, spec, id, s.locale)}</span>
                    <button
                      type="button"
                      className="btn-ghost text-xs"
                      onClick={() => onFixStep(id)}
                    >
                      {s.t("builder.launch.fix")}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="label">{s.t("builder.launch.checks")}</div>
          <ul className="space-y-1 text-sm">
            {draft.checks.map((c, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 text-left"
                  onClick={() => setOpenCheck(openCheck === i ? null : i)}
                >
                  <span className={c.ok ? "text-ok" : "text-danger"}>{c.ok ? "✓" : "✕"}</span>
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                </button>
                {(openCheck === i || (!c.ok && openCheck === null)) && (
                  <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface-2 p-2 text-xs">
                    {c.transcript.join("\n")}
                  </pre>
                )}
              </li>
            ))}
          </ul>
          {failed.length > 0 && (
            <div className="mt-3 rounded-lg border border-line p-3">
              <p className="text-xs text-muted">{s.t("builder.launch.renewHint")}</p>
              <button
                type="button"
                className="btn-secondary mt-2 text-xs"
                disabled={renew.busy || dirty}
                onClick={() => void renew.run().catch(() => {})}
              >
                {s.t("builder.launch.renew")}
              </button>
              <ErrorBox error={renew.error} />
            </div>
          )}
        </Card>
        <Card title={s.t("builder.launch.title")}>
          {view.telegram === null ? (
            <p className="text-sm">
              {s.t("builder.launch.noTelegram")}{" "}
              <Link to="/admin/settings" className="underline">
                {s.t("builder.launch.toSettings")}
              </Link>
            </p>
          ) : !view.canLaunch ? (
            <p className="text-sm text-muted">{s.t("builder.launch.noRole")}</p>
          ) : already ? (
            <p className="text-sm text-ok">{s.t("builder.launch.already")}</p>
          ) : (
            <button
              type="button"
              className="btn-primary"
              disabled={!ready || launch.busy}
              onClick={() => void launch.run().catch(() => {})}
            >
              {s.t("builder.launch.go")}
            </button>
          )}
          {done &&
            (done.ok ? (
              <p className="mt-3 text-sm text-ok">
                {done.version === null
                  ? s.t("builder.shopBot")
                  : s.t("builder.launch.done", { n: done.version })}
                {!done.telegram && ` ${s.t("builder.launch.menuLater")}`}
              </p>
            ) : (
              <p className="mt-3 text-sm text-danger">
                {s.t(`builder.launch.reason.${done.reason}` as AdminKey)}
              </p>
            ))}
          {Object.values(spec.steps).some(
            (st) => st.type === "block" && st.block === "ticket.issue",
          ) && <p className="mt-3 text-sm text-muted">{s.t("builder.launch.scanHint")}</p>}
          <ErrorBox error={launch.error ?? restore.error} />
        </Card>
      </div>
      <Card title={s.t("builder.versions")} className="self-start">
        <p className="mb-3 text-sm text-muted">{s.t("builder.versionsHint")}</p>
        <ErrorBox error={loadVersions.error} />
        {!versions.length && !loadVersions.busy && <Empty>{s.t("builder.noVersions")}</Empty>}
        <ul className="space-y-2 text-sm">
          {versions.map((v) => (
            <li key={v.version} className="flex items-center justify-between gap-2">
              <span>
                {s.t("builder.version", { n: v.version })}
                <span className="block text-xs text-muted">
                  {new Date(v.at).toLocaleString(s.locale)}
                </span>
              </span>
              {v.version === view.liveVersion ? (
                <Badge tone="ok">{s.t("builder.current")}</Badge>
              ) : (
                view.canLaunch && (
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    disabled={restore.busy}
                    onClick={() => void restore.run(v.version).catch(() => {})}
                  >
                    {s.t("builder.restore")}
                  </button>
                )
              )}
            </li>
          ))}
          {view.liveVersion !== null && view.canLaunch && (
            <li className="flex items-center justify-between gap-2 border-t border-line pt-2">
              <span>{s.t("builder.shopBot")}</span>
              <button
                type="button"
                className="btn-ghost text-xs"
                disabled={restore.busy}
                onClick={() => void restore.run(null).catch(() => {})}
              >
                {s.t("builder.restore")}
              </button>
            </li>
          )}
        </ul>
        {more && (
          <button
            type="button"
            className="btn-ghost mt-2 text-xs"
            onClick={() => void loadVersions.run(versions.at(-1)?.version).catch(() => {})}
          >
            {s.t("builder.more")}
          </button>
        )}
      </Card>
    </div>
  );
}
