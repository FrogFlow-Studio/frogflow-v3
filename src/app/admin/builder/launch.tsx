import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  builderVersionSpecFn,
  builderVersionsFn,
  closeBuilderTestFn,
  openBuilderTestFn,
  publishBuilderFn,
  renewChecksFn,
  rollbackBuilderFn,
} from "@/app/admin/builder.functions";
import { compareSpecs, isSame } from "@/core/builder/build/compare";
import { LIMITS, usage } from "@/core/builder/build/limits";
import type { BotSpec } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Card, Empty, ErrorBox, useAction } from "@/app/ui";
import { stepTitle, tableTitle } from "./labels";
import { LinksCard } from "./links";
import type { BuilderView, DraftView, Screen } from "./shared";

/** Сколько места в боте занято. Клиентов и записей это не касается. */
function Room({ s, spec }: { s: Screen; spec: BotSpec }) {
  const used = useMemo(() => usage(spec), [spec]);
  return (
    <Card title={s.t("builder.room")}>
      <ul className="space-y-3 text-sm">
        {(["steps", "tables", "size"] as const).map((k) => {
          const part = Math.min(100, Math.ceil((used[k] / LIMITS[k]) * 100));
          return (
            <li key={k}>
              <div className="flex justify-between gap-3">
                <span id={`room-${k}`}>{s.t(`builder.room.${k}`)}</span>
                <span className="text-muted">
                  {k === "size"
                    ? `${part}%`
                    : s.t("builder.room.of", { n: used[k], max: LIMITS[k] })}
                </span>
              </div>
              <div
                role="meter"
                className="mt-1 h-1.5 overflow-hidden rounded bg-surface-2"
                aria-labelledby={`room-${k}`}
                aria-valuenow={part}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full bg-accent" style={{ width: `${part}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-sm text-muted">{s.t("builder.room.hint")}</p>
    </Card>
  );
}

type Versions = Awaited<ReturnType<typeof builderVersionsFn>>["versions"];
type Launch = Awaited<ReturnType<typeof publishBuilderFn>>;

/** Чем кончился запуск или возврат версии. */
function LaunchResult({ s, done }: { s: Screen; done: Launch | null }) {
  if (!done) return null;
  return done.ok ? (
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
  );
}

/** Готов ли сохранённый черновик к запуску. */
const canGo = (draft: DraftView, dirty: boolean) =>
  !dirty &&
  !draft.blanks.steps.length &&
  !draft.blanks.tables.length &&
  !draft.lost.length &&
  draft.checks.every((c) => c.ok);

/** Кнопка запуска или то, чего для неё не хватает: Telegram, прав. */
export function LaunchGo({
  s,
  view,
  draft,
  dirty,
  onDone,
}: {
  s: Screen;
  view: BuilderView;
  draft: DraftView;
  dirty: boolean;
  onDone: (r: Launch) => void;
}) {
  const [done, setDone] = useState<Launch | null>(null);
  const launch = useAction(async () => {
    if (!window.confirm(s.t("builder.launch.warn", { bot: view.telegram ?? "" }))) return;
    const r = await publishBuilderFn({ data: { draftId: draft.id } });
    setDone(r);
    onDone(r);
    await s.refresh();
  });
  const already = draft.publishedVersion !== null && draft.publishedVersion === view.liveVersion;
  const ready = canGo(draft, dirty);
  return (
    <>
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
      <LaunchResult s={s} done={done} />
      <ErrorBox error={launch.error} />
    </>
  );
}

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
  const [against, setAgainst] = useState<{ version: number; spec: BotSpec } | null>(null);
  const compare = useAction(async (version: number) => {
    if (against?.version === version) return setAgainst(null);
    const r = await builderVersionSpecFn({ data: { version } });
    if (r.spec) setAgainst({ version, spec: JSON.parse(r.spec) as BotSpec });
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
  const ready = canGo(draft, dirty);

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
          <LaunchGo
            s={s}
            view={view}
            draft={draft}
            dirty={dirty}
            onDone={() => {
              setDone(null);
              void loadVersions.run().catch(() => {});
            }}
          />
          <LaunchResult s={s} done={done} />
          {Object.values(spec.steps).some(
            (st) => st.type === "block" && st.block === "ticket.issue",
          ) && <p className="mt-3 text-sm text-muted">{s.t("builder.launch.scanHint")}</p>}
          <ErrorBox error={restore.error} />
        </Card>
      </div>
      <div className="space-y-4">
        <TestLink s={s} view={view} />
        <LinksCard key={view.liveVersion ?? 0} s={s} canLaunch={view.canLaunch} />
        <Room s={s} spec={spec} />
        <Card title={s.t("builder.versions")}>
          <p className="mb-3 text-sm text-muted">{s.t("builder.versionsHint")}</p>
          <ErrorBox error={loadVersions.error ?? compare.error} />
          {!versions.length && !loadVersions.busy && <Empty>{s.t("builder.noVersions")}</Empty>}
          <ul className="space-y-2 text-sm">
            {versions.map((v) => (
              <li key={v.version} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 flex-1">
                    {s.t("builder.version", { n: v.version })}
                    <span className="block text-xs text-muted">
                      {new Date(v.at).toLocaleString(s.locale)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    aria-expanded={against?.version === v.version}
                    disabled={compare.busy}
                    onClick={() => void compare.run(v.version).catch(() => {})}
                  >
                    {s.t("builder.compare")}
                  </button>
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
                </div>
                {against?.version === v.version && (
                  <Changes s={s} before={against.spec} after={spec} />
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
    </div>
  );
}

/** Черновик в настоящем Telegram: ссылка для себя и команды, клиенты говорят с прежним ботом. */
function TestLink({ s, view }: { s: Screen; view: BuilderView }) {
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const open = useAction(async () => {
    const r = await openBuilderTestFn();
    setCopied(false);
    setNote(
      !r.ok
        ? s.t(`builder.test.${r.reason}` as AdminKey)
        : r.telegram
          ? null
          : s.t("builder.test.later"),
    );
    await s.refresh();
  });
  const close = useAction(async () => {
    await closeBuilderTestFn();
    setNote(null);
    await s.refresh();
  });
  const { test } = view;
  return (
    <Card title={s.t("builder.test.title")}>
      <p className="mb-3 text-sm text-muted">{s.t("builder.test.lead")}</p>
      {view.telegram === null ? (
        <p className="text-sm">{s.t("builder.launch.noTelegram")}</p>
      ) : (
        <>
          {test && (
            <div className="mb-3 space-y-1">
              <a
                href={test.url}
                target="_blank"
                rel="noreferrer"
                className="block break-all text-sm underline"
              >
                {test.url}
              </a>
              <p className="text-xs text-muted">
                {s.t("builder.test.until", { at: new Date(test.until).toLocaleString(s.locale) })}
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {test && (
              <button
                type="button"
                className="btn-secondary text-sm"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(test.url)
                    .then(() => setCopied(true))
                    .catch(() => {})
                }
              >
                {s.t(copied ? "builder.test.copied" : "builder.test.copy")}
              </button>
            )}
            <button
              type="button"
              className={test ? "btn-ghost text-sm" : "btn-secondary text-sm"}
              disabled={open.busy || close.busy}
              onClick={() => void open.run().catch(() => {})}
            >
              {s.t(test ? "builder.test.renew" : "builder.test.open")}
            </button>
            {test && (
              <button
                type="button"
                className="btn-ghost text-sm text-danger"
                disabled={open.busy || close.busy}
                onClick={() => void close.run().catch(() => {})}
              >
                {s.t("builder.test.close")}
              </button>
            )}
          </div>
        </>
      )}
      {note && <p className="mt-2 text-sm text-warn">{note}</p>}
      <ErrorBox error={open.error ?? close.error} />
    </Card>
  );
}

/** Чем черновик отличается от прежней версии: что появилось, пропало и изменилось. */
function Changes({ s, before, after }: { s: Screen; before: BotSpec; after: BotSpec }) {
  const d = compareSpecs(before, after);
  if (isSame(d)) return <p className="text-xs text-muted">{s.t("builder.compare.same")}</p>;
  const step = (spec: BotSpec) => (id: string) => stepTitle(s.t, spec, id, s.locale);
  const table = (spec: BotSpec) => (k: string) =>
    tableTitle(s.t, k, spec.tables[k]?.label ?? null, s.locale);
  const groups: Array<[AdminKey, string[]]> = [
    ["builder.compare.added", d.added.map(step(after))],
    ["builder.compare.removed", d.removed.map(step(before))],
    [
      "builder.compare.changed",
      d.changed.map(
        ({ id, what }) =>
          `${step(after)(id)} (${what.map((w) => s.t(`builder.compare.${w}` as AdminKey)).join(", ")})`,
      ),
    ],
    ["builder.compare.tablesAdded", d.tables.added.map(table(after))],
    ["builder.compare.tablesRemoved", d.tables.removed.map(table(before))],
    ["builder.compare.tablesChanged", d.tables.changed.map(table(after))],
    ["builder.compare.parts", d.parts.map((p) => s.t(`builder.compare.part.${p}` as AdminKey))],
  ];
  return (
    <dl className="space-y-2 rounded-md bg-surface-2 p-3 text-xs">
      {groups.map(([key, list]) =>
        list.length ? (
          <div key={key}>
            <dt className="font-medium">{s.t(key)}</dt>
            {list.map((x, i) => (
              <dd key={i} className="break-words text-muted">
                {x}
              </dd>
            ))}
          </div>
        ) : null,
      )}
    </dl>
  );
}
