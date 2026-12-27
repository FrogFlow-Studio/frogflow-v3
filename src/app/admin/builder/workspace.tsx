import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from "react";
import { editBuilderFn, undoBuilderFn } from "@/app/admin/builder.functions";
import { blankLangs, blanks } from "@/core/builder/build/edit";
import { isBlankBot, type FirstStep } from "@/core/builder/build/first-steps";
import { hardIssues, issuesByStep } from "@/core/builder/build/issues";
import { overLimit } from "@/core/builder/build/limits";
import type { BotSpec, Lang } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Card, ErrorBox, useAction } from "@/app/ui";
import { TranslateTexts } from "./ai";
import { BotSettings } from "./bot";
import { MenuEditor } from "./buttons";
import { ClientsTab } from "./clients";
import { DataTab } from "./data";
import { BotTables } from "./rows";
import { FirstSteps, rememberFirst, useFirstSteps } from "./first-steps";
import { Guide } from "./guide";
import { LaunchTab } from "./launch";
import { limitText } from "./labels";
import { LogicPanel } from "./logic";
import { TriggerFolds } from "./triggers";
import { Phone } from "./phone";
import { MailTab } from "./mails";
import { SchemeMap } from "./map";
import { AddStep, placesOf, usualPlace, type Place } from "./palette";
import { ReportTab } from "./report";
import { SaveBar } from "./save-bar";
import { StepList, StepPanel } from "./scheme";
import type { BuilderView, DraftView, Screen } from "./shared";
import { AiLocked, OutcomeNote } from "./start";
import { useDraft } from "./use-draft";

export const TABS = ["scheme", "data", "clients", "mail", "report", "launch"] as const;
export type Tab = (typeof TABS)[number];
/** Вкладки, на которых правят самого бота: над ними стоит полоса сохранения. */
const EDITS: readonly Tab[] = ["scheme", "data"];
const PEOPLE: readonly Tab[] = ["clients", "mail", "report"];

function TabBar({
  s,
  tabs,
  tab,
  setTab,
}: {
  s: Screen;
  tabs: readonly Tab[];
  tab: Tab;
  setTab: (t: Tab) => void;
}) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((k) => (
        <button
          key={k}
          role="tab"
          type="button"
          aria-selected={tab === k}
          onClick={() => setTab(k)}
          className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-sm ${tab === k ? "border-accent font-medium" : "border-transparent text-muted"}`}
        >
          {s.t(`builder.tab.${k}` as AdminKey)}
        </button>
      ))}
    </div>
  );
}

/** Вкладки о людях: от черновика не зависят. */
function PeopleTab({
  s,
  view,
  spec,
  tab,
  onStep,
  client,
}: {
  s: Screen;
  view: BuilderView;
  spec: BotSpec;
  tab: Tab;
  onStep: (id: string) => void;
  client?: string | undefined;
}) {
  if (tab === "clients")
    return <ClientsTab s={s} spec={spec} canErase={view.canLaunch} start={client} />;
  if (tab === "mail")
    return (
      <MailTab
        s={s}
        spec={spec}
        live={view.liveVersion !== null}
        canSend={view.canLaunch}
        utcOffset={view.utcOffset}
      />
    );
  if (tab === "report") return <ReportTab s={s} onStep={onStep} />;
  return null;
}

/** Схему собирают заново, а прежний бот работает: его клиенты, рассылки и отчёт на месте. */
export function RunningBot({
  s,
  view,
  tab,
  setTab,
  children,
}: {
  s: Screen;
  view: BuilderView;
  tab: Tab;
  setTab: (t: Tab) => void;
  children: ReactNode;
}) {
  const spec = useMemo(
    () => (view.liveSpec ? (JSON.parse(view.liveSpec) as BotSpec) : null),
    [view.liveSpec],
  );
  const [client, setClient] = useState<string>();
  if (!spec) return children;
  const people = tab === "data" || PEOPLE.includes(tab);
  const go = (t: Tab) => {
    setClient(undefined);
    setTab(t);
  };
  return (
    <div className="space-y-4">
      <TabBar
        s={s}
        tabs={["scheme", "data", ...PEOPLE]}
        tab={people ? tab : "scheme"}
        setTab={go}
      />
      {tab === "data" ? (
        <BotTables
          s={s}
          onClient={(chat) => {
            setClient(chat);
            setTab("clients");
          }}
        />
      ) : people ? (
        <PeopleTab
          s={s}
          view={view}
          spec={spec}
          tab={tab}
          client={client}
          onStep={() => setTab("scheme")}
        />
      ) : (
        children
      )}
    </div>
  );
}

/**
 * Собранный бот: схема, данные, запуск. Правки руками сохраняются сами (use-draft.ts); проба в
 * телефоне идёт по схеме на экране, даже если она ещё не сохранена.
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
  const d = useDraft(draft, s);
  const base = d.stored;
  const [selected, setSelected] = useState<string | null>(base.start);
  // Пустой лист: первым делом шаги, из которых собирают бота.
  const [adding, setAdding] = useState(() => isBlankBot(base));
  const [place, setPlace] = useState<Place | null>(null);
  /** Чью карточку открыть во вкладке «Клиенты»: пришли из строки таблицы. */
  const [client, setClient] = useState<string>();
  const middle = useRef<HTMLDivElement>(null);
  const [lang, setLang] = useState<Lang>(
    base.bot.languages.includes(s.locale as Lang) ? (s.locale as Lang) : base.bot.defaultLanguage,
  );
  const [cant, setCant] = useState<string | null>(null);
  const [instruction, setInstruction] = useState("");
  const [aiResult, setAiResult] = useState<string | null>(null);
  const { local, dirty } = d;
  // Шаг мог исчезнуть: его убрали, отменили или пришло описание с сервера.
  const chosen = selected && local.steps[selected] ? selected : null;
  const late = useDeferredValue(local);
  const wrong = useMemo(() => issuesByStep(hardIssues(late)), [late]);
  const here = { from: draft.id, shop: view.shop };
  const shownLang = local.bot.languages.includes(lang) ? lang : local.bot.defaultLanguage;
  const change = (next: BotSpec | null, problem?: string) => {
    const over = next && overLimit(local, next);
    setCant(over ? limitText(s.t, over) : next ? null : (problem ?? s.t("builder.cant")));
    if (next && !over) d.change(next);
  };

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
      : ((chosen ? usualPlace(local, chosen) : null) ?? usualPlace(local, local.start));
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
  const first = useFirstSteps(view.shop);
  const phone = useRef<HTMLDivElement>(null);
  const fixStep = (id: string) => {
    select(id);
    // Пусто может быть только на втором языке: сразу открываем его, а не заполненный.
    const step = local.steps[id];
    const empty = step ? [...blankLangs(step)] : [];
    if (empty.length && !empty.includes(shownLang)) setLang(empty[0]!);
    setTab("scheme");
  };
  const goFirst = (step: FirstStep) => {
    if (step === "launch") return setTab("launch");
    if (step === "fill") return gaps.steps[0] ? fixStep(gaps.steps[0]) : setTab("data");
    setTab("scheme");
    if (step === "add") return add(null);
    requestAnimationFrame(() => phone.current?.scrollIntoView({ block: "center" }));
  };
  const live = view.liveVersion;
  // Пока не прочли, на чём владелец остановился, схему не показываем: она бы мелькнула и пропала.
  if (!first.memo && tab === "scheme") return <div className="min-h-96" aria-busy />;
  if (first.memo?.guide && tab === "scheme")
    return (
      <Guide
        s={s}
        view={view}
        draft={draft}
        d={d}
        problem={cant}
        onChange={change}
        at={first.memo.at ?? 0}
        setAt={(at) => {
          setCant(null);
          first.put({ at });
        }}
        onLeave={(to) => {
          first.put({ guide: false });
          setAdding(false);
          if (to === "launch") setTab("launch");
        }}
        onLaunched={() => rememberFirst(view.shop, { guide: false })}
      />
    );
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
        <div className="flex flex-wrap gap-1">
          {live === null && first.memo?.guide === false && tab === "scheme" && (
            <button
              type="button"
              className="btn-ghost text-sm"
              onClick={() => first.put({ guide: true, at: 0 })}
            >
              {s.t("builder.guide.again")}
            </button>
          )}
          <button type="button" className="btn-ghost text-sm" onClick={onStartOver}>
            {s.t("builder.startOver")}
          </button>
        </div>
      </div>
      <TabBar
        s={s}
        tabs={TABS}
        tab={tab}
        setTab={(t) => {
          setClient(undefined);
          setTab(t);
        }}
      />

      {live === null && first.memo && !first.memo.hidden && EDITS.includes(tab) && (
        <FirstSteps
          s={s}
          spec={local}
          tried={!!first.memo.tried}
          telegram={view.telegram !== null}
          onGo={goFirst}
          onHide={() => first.put({ hidden: true })}
        />
      )}
      {EDITS.includes(tab) && (
        <SaveBar
          s={s}
          spec={local}
          d={d}
          undo={
            d.undo ?? (draft.undo.length && !dirty ? () => void undo.run().catch(() => {}) : null)
          }
          busy={undo.busy}
          problem={cant}
          onStep={(id) => {
            select(id);
            setTab("scheme");
          }}
        />
      )}
      <ErrorBox error={undo.error} />

      {tab === "scheme" && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[14rem_minmax(0,1fr)_19rem] 2xl:grid-cols-[18rem_minmax(0,1fr)_22rem]">
            <StepList
              s={s}
              spec={local}
              selected={chosen}
              onSelect={select}
              onAdd={() => add(place)}
              blankSteps={gaps.steps}
              wrong={wrong}
            />
            <div ref={middle} className="min-w-0 scroll-mt-16">
              {adding ? (
                <AddStep
                  s={s}
                  spec={local}
                  place={at}
                  utcOffset={view.utcOffset}
                  here={here}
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
                  key={`${chosen}:${d.epoch}`}
                  s={s}
                  spec={local}
                  id={chosen}
                  lang={shownLang}
                  setLang={setLang}
                  onChange={change}
                  onSelect={select}
                  onAdd={add}
                  here={here}
                  wrong={(chosen && wrong.get(chosen)) || []}
                />
              )}
            </div>
            <div
              ref={phone}
              className="w-full max-w-md lg:col-start-2 xl:sticky xl:top-16 xl:col-start-3 xl:self-start"
            >
              <div className="mb-1 text-sm font-semibold">{s.t("builder.phone")}</div>
              <Phone
                s={s}
                spec={local}
                step={chosen}
                onTried={() => {
                  if (!first.memo?.tried) first.put({ tried: true });
                }}
              />
            </div>
          </div>
          <SchemeMap s={s} spec={local} selected={chosen} onSelect={select} onChange={change} />
          <MenuEditor
            key={`menu${d.epoch}`}
            s={s}
            spec={local}
            lang={shownLang}
            setLang={setLang}
            onChange={change}
          />
          <LogicPanel
            key={`logic${d.epoch}`}
            s={s}
            spec={local}
            onChange={change}
            onSelect={select}
          />
          <TriggerFolds
            key={`triggers${d.epoch}`}
            s={s}
            spec={local}
            onChange={change}
            onSelect={select}
          />
          <BotSettings key={`bot${d.epoch}`} s={s} spec={local} onChange={change} />
          <TranslateTexts s={s} spec={local} update={d.update} />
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
            <ErrorBox error={edit.error} />
            {draft.undo.at(-1) && (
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
      {tab === "data" && (
        <DataTab
          key={d.epoch}
          s={s}
          spec={local}
          onChange={change}
          onClient={(chat) => {
            setClient(chat);
            setTab("clients");
          }}
        />
      )}
      <PeopleTab
        s={s}
        view={view}
        spec={local}
        tab={tab}
        client={client}
        onStep={(id) => {
          select(id);
          setTab("scheme");
        }}
      />
      {tab === "launch" && (
        <LaunchTab
          s={s}
          view={view}
          draft={draft}
          spec={base}
          dirty={dirty}
          onFixStep={fixStep}
          onFixTable={() => setTab("data")}
        />
      )}
    </div>
  );
}
