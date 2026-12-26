import { useEffect, useMemo, useState } from "react";
import { editBuilderFn, saveBuilderFn, undoBuilderFn } from "@/app/admin/builder.functions";
import { blanks, diffSpec } from "@/core/builder/build/edit";
import type { BotSpec, Lang } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Card, ErrorBox, useAction } from "@/app/ui";
import { DataTab } from "./data";
import { issueText } from "./labels";
import { LaunchTab } from "./launch";
import { Phone } from "./phone";
import { SchemeMap } from "./map";
import { StepList, StepPanel } from "./scheme";
import type { BuilderView, DraftView, Screen } from "./shared";
import { AiLocked, OutcomeNote } from "./start";

export type Tab = "scheme" | "data" | "launch";

type Saved =
  | { kind: "ok" }
  | { kind: "stale" }
  | { kind: "invalid"; issues: Array<{ code: string; path: string }> }
  | { kind: "cant"; text: string };

/**
 * Собранный бот: схема, данные, запуск. Правки руками копятся на странице и уходят на сервер
 * одной разницей по «Сохранить»; проба в телефоне идёт уже по несохранённой схеме.
 */
export function Workspace({
  s,
  view,
  draft,
  tab,
  setTab,
  onStartOver,
}: {
  s: Screen;
  view: BuilderView;
  draft: DraftView;
  tab: Tab;
  setTab: (t: Tab) => void;
  onStartOver: () => void;
}) {
  const base = useMemo(() => JSON.parse(draft.spec!) as BotSpec, [draft.spec]);
  const [local, setLocal] = useState<BotSpec>(base);
  const [selected, setSelected] = useState<string | null>(base.start);
  const [lang, setLang] = useState<Lang>(
    base.bot.languages.includes(s.locale as Lang) ? (s.locale as Lang) : base.bot.defaultLanguage,
  );
  const [saved, setSaved] = useState<Saved | null>(null);
  const [instruction, setInstruction] = useState("");
  const [aiResult, setAiResult] = useState<string | null>(null);
  // Сервер прислал новое описание (сохранили, ИИ поправил, отменили правку): с него и начинаем.
  useEffect(() => {
    setLocal(base);
    setSelected((id) => (id && base.steps[id] ? id : base.start));
  }, [base]);

  const diff = useMemo(() => diffSpec(base, local), [base, local]);
  const dirty = Object.keys(diff).length > 0;
  const change = (next: BotSpec | null, problem?: string) => {
    if (next) {
      setLocal(next);
      setSaved(null);
    } else setSaved({ kind: "cant", text: problem ?? s.t("builder.cant") });
  };

  const save = useAction(async () => {
    const r = await saveBuilderFn({
      data: { draftId: draft.id, base: draft.hash!, patch: JSON.stringify(diff) },
    });
    if (r.result === "invalid") setSaved({ kind: "invalid", issues: r.issues });
    else if (r.result === "stale") setSaved({ kind: "stale" });
    else {
      setSaved({ kind: "ok" });
      await s.refresh();
    }
  });
  const edit = useAction(async () => {
    const r = await editBuilderFn({ data: { draftId: draft.id, instruction } });
    setAiResult(r.result);
    if (r.result === "ok") setInstruction("");
    await s.refresh();
  });
  const undo = useAction(async () => {
    await undoBuilderFn({ data: { draftId: draft.id } });
    await s.refresh();
  });

  const gaps = blanks(local);
  const live = view.liveVersion;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{local.bot.name}</h2>
          {live !== null && draft.publishedVersion === live ? (
            <Badge tone="ok">{s.t("builder.state.live", { n: live })}</Badge>
          ) : (
            <>
              <Badge>{s.t("builder.state.draft")}</Badge>
              {live !== null && (
                <Badge tone="accent">{s.t("builder.state.liveOther", { n: live })}</Badge>
              )}
            </>
          )}
        </div>
        <button type="button" className="btn-ghost text-sm" onClick={onStartOver}>
          {s.t("builder.startOver")}
        </button>
      </div>
      <div role="tablist" className="flex gap-1 border-b border-line">
        {(["scheme", "data", "launch"] as const).map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === k ? "border-accent font-medium" : "border-transparent text-muted"}`}
          >
            {s.t(`builder.tab.${k}` as AdminKey)}
          </button>
        ))}
      </div>

      {(dirty || saved) && tab !== "launch" && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2 shadow-sm">
          {dirty && <span className="text-sm">{s.t("builder.unsaved")}</span>}
          {dirty && (
            <>
              <button
                type="button"
                className="btn-primary"
                disabled={save.busy}
                onClick={() => void save.run().catch(() => {})}
              >
                {s.t("builder.save")}
              </button>
              <button
                type="button"
                className="btn-ghost text-sm"
                onClick={() => {
                  setLocal(base);
                  setSaved(null);
                }}
              >
                {s.t("builder.discard")}
              </button>
            </>
          )}
          {saved?.kind === "ok" && !dirty && (
            <span className="text-sm text-ok">{s.t("builder.saved")}</span>
          )}
          {saved?.kind === "stale" && (
            <span className="text-sm text-danger">{s.t("builder.stale")}</span>
          )}
          {saved?.kind === "cant" && <span className="text-sm text-danger">{saved.text}</span>}
          {saved?.kind === "invalid" && (
            <div className="w-full text-sm text-danger">
              {s.t("builder.invalid")}
              <ul className="mt-1 list-disc pl-5">
                {saved.issues.map((i, n) => (
                  <li key={n}>
                    {s.t("builder.issue", { path: i.path })}: {issueText(s.t, i.code)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ErrorBox error={save.error} />
        </div>
      )}

      {tab === "scheme" && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[18rem_minmax(0,1fr)_22rem]">
            <StepList
              s={s}
              spec={local}
              selected={selected}
              onSelect={setSelected}
              blankSteps={gaps.steps}
            />
            <StepPanel
              s={s}
              spec={local}
              id={selected}
              lang={lang}
              setLang={setLang}
              onChange={change}
              onSelect={setSelected}
            />
            <div className="xl:sticky xl:top-4 xl:self-start">
              <div className="mb-1 text-sm font-semibold">{s.t("builder.phone")}</div>
              <Phone s={s} spec={local} />
            </div>
          </div>
          <SchemeMap
            s={s}
            spec={local}
            selected={selected}
            onSelect={setSelected}
            onChange={change}
          />
          <Card title={s.t("builder.aiEdit")}>
            {draft.error && (
              <p className="mb-2 text-sm text-danger">
                {s.t(`builder.err.${draft.error}` as AdminKey)}
              </p>
            )}
            <textarea
              className="input min-h-20"
              maxLength={1500}
              value={instruction}
              placeholder={s.t("builder.aiEditPlaceholder")}
              onChange={(e) => setInstruction(e.target.value)}
            />
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn-primary"
                disabled={view.ai !== "ok" || dirty || instruction.trim().length < 3 || edit.busy}
                onClick={() => void edit.run().catch(() => {})}
              >
                {s.t("builder.aiEditSend")}
              </button>
              {dirty && <span className="text-xs text-muted">{s.t("builder.aiEditUnsaved")}</span>}
              <AiLocked ai={view.ai} s={s} />
            </div>
            <OutcomeNote result={aiResult} s={s} />
            <ErrorBox error={edit.error ?? undo.error} />
            {draft.undo.length > 0 && (
              <button
                type="button"
                className="btn-ghost mt-3 text-xs"
                disabled={undo.busy || dirty}
                onClick={() => void undo.run().catch(() => {})}
              >
                ↶ {s.t("builder.undo", { text: draft.undo.at(-1)!.slice(0, 80) })}
              </button>
            )}
          </Card>
        </>
      )}
      {tab === "data" && <DataTab s={s} spec={local} onChange={change} />}
      {tab === "launch" && (
        <LaunchTab
          s={s}
          view={view}
          draft={draft}
          spec={base}
          dirty={dirty}
          onFixStep={(id) => {
            setSelected(id);
            setTab("scheme");
          }}
          onFixTable={() => setTab("data")}
        />
      )}
    </div>
  );
}
