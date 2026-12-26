import { useEffect, useMemo, useRef, useState } from "react";
import { editBuilderFn, saveBuilderFn, undoBuilderFn } from "@/app/admin/builder.functions";
import { blanks, diffSpec } from "@/core/builder/build/edit";
import type { BotSpec, Lang } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Card, ErrorBox, useAction } from "@/app/ui";
import { BotSettings } from "./bot";
import { MenuEditor } from "./buttons";
import { DataTab } from "./data";
import { issueText, stepTitle } from "./labels";
import { LaunchTab } from "./launch";
import { LogicPanel } from "./logic";
import { Phone } from "./phone";
import { SchemeMap } from "./map";
import { AddStep, placesOf, usualPlace, type Place } from "./palette";
import { StepList, StepPanel } from "./scheme";
import type { BuilderView, DraftView, Screen } from "./shared";
import { AiLocked, OutcomeNote } from "./start";

export type Tab = "scheme" | "data" | "launch";

type Saved =
  | { kind: "ok" }
  | { kind: "stale" }
  | { kind: "invalid"; issues: Array<{ code: string; path: string }> }
  | { kind: "cant"; text: string };

/** Разделы бота, где ошибку не показать на шаге. */
const PARTS: Record<string, AdminKey> = {
  menu: "builder.menu",
  words: "builder.words",
  fallback: "builder.fallback",
  links: "builder.startLinks",
};

/** Бот, в котором кроме приветствия и связи с человеком ничего нет. */
const isBlank = (spec: BotSpec) =>
  Object.values(spec.steps).every((x) => x.type === "message" || x.type === "handoff") &&
  Object.keys(spec.steps).length <= 2;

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
  // Пустой лист: первым делом список шагов, из которых собирают бота.
  const [adding, setAdding] = useState(() => isBlank(base));
  const [place, setPlace] = useState<Place | null>(null);
  const middle = useRef<HTMLDivElement>(null);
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
  const shownLang = local.bot.languages.includes(lang) ? lang : local.bot.defaultLanguage;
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

  // Место могло исчезнуть вместе с шагом: тогда обычное место у выбранного шага или у начала.
  const at =
    place && placesOf(local, place.after).includes(place.slot)
      ? place
      : ((selected ? usualPlace(local, selected) : null) ?? usualPlace(local, local.start));
  // На телефоне шаг открывается под списком: показываем его, а не оставляем за краем.
  const show = () =>
    requestAnimationFrame(() => {
      const top = middle.current?.getBoundingClientRect().top ?? 0;
      if (top < 0 || top > window.innerHeight * 0.6)
        middle.current?.scrollIntoView({ block: "start" });
    });
  const select = (id: string | null) => {
    setSelected(id);
    setAdding(false);
    setPlace(null);
    show();
  };
  const add = (p: Place | null) => {
    setPlace(p);
    setAdding(true);
    show();
  };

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
                {saved.issues.map((i, n) => {
                  const id = /^steps\.([^.]+)/.exec(i.path)?.[1];
                  const known = id !== undefined && local.steps[id] !== undefined;
                  const where = s.t("builder.issue", {
                    path: known
                      ? stepTitle(s.t, local, id, s.locale)
                      : PARTS[i.path.split(".")[0]!]
                        ? s.t(PARTS[i.path.split(".")[0]!]!)
                        : i.path,
                  });
                  return (
                    <li key={n}>
                      {known ? (
                        <button type="button" className="underline" onClick={() => select(id)}>
                          {where}
                        </button>
                      ) : (
                        where
                      )}
                      : {issueText(s.t, i.code)}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <ErrorBox error={save.error} />
        </div>
      )}

      {tab === "scheme" && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[14rem_minmax(0,1fr)_19rem] 2xl:grid-cols-[18rem_minmax(0,1fr)_22rem]">
            <StepList
              s={s}
              spec={local}
              selected={selected}
              onSelect={select}
              onAdd={() => add(place)}
              blankSteps={gaps.steps}
            />
            <div ref={middle} className="min-w-0 scroll-mt-16">
              {adding ? (
                <AddStep
                  s={s}
                  spec={local}
                  place={at}
                  utcOffset={view.utcOffset}
                  onPlace={setPlace}
                  onClose={() => setAdding(false)}
                  onAdded={(next, id, then) => {
                    change(next);
                    setSelected(id);
                    // Следующий шаг по умолчанию встанет за всей новой цепочкой.
                    setPlace(then);
                    setAdding(false);
                    show();
                  }}
                />
              ) : (
                <StepPanel
                  key={selected}
                  s={s}
                  spec={local}
                  id={selected}
                  lang={shownLang}
                  setLang={setLang}
                  onChange={change}
                  onSelect={select}
                  onAdd={add}
                />
              )}
            </div>
            <div className="w-full max-w-md lg:col-start-2 xl:sticky xl:top-16 xl:col-start-3 xl:self-start">
              <div className="mb-1 text-sm font-semibold">{s.t("builder.phone")}</div>
              <Phone s={s} spec={local} />
            </div>
          </div>
          <SchemeMap s={s} spec={local} selected={selected} onSelect={select} onChange={change} />
          <MenuEditor s={s} spec={local} lang={shownLang} setLang={setLang} onChange={change} />
          <LogicPanel s={s} spec={local} onChange={change} onSelect={select} />
          <BotSettings s={s} spec={local} onChange={change} />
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
                ↶{" "}
                {draft.undo.at(-1)
                  ? s.t("builder.undo", { text: draft.undo.at(-1)!.slice(0, 80) })
                  : s.t("builder.undoPlain")}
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
            select(id);
            setTab("scheme");
          }}
          onFixTable={() => setTab("data")}
        />
      )}
    </div>
  );
}
