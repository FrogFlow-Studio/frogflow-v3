import { AiLocked } from "./start";
import { useState, type ReactNode } from "react";
import {
  addCase,
  addLink as putNewLink,
  addName,
  addOption,
  addRule,
  addWords,
  branchToCases,
  moveCase,
  nameUsers,
  percents,
  putLink,
  readSum,
  removeCase,
  removeLink,
  removeName,
  removeOption,
  removeRule,
  removeWords,
  rename,
  setCaseMode,
  setAiHelp,
  setFallback,
  setNudge,
  setRepeat,
  setRule,
  setShare,
  setSum,
  setTag,
  setWords,
  waitsForClient,
  type Named,
  type Repeat,
  type Sum,
} from "@/core/builder/build/logic";
import { caseVars, linkTo, UNITS, type Unit } from "@/core/builder/build/settings";
import { MAX_CASES } from "@/core/builder/spec/schema";
import { varsBefore } from "@/core/builder/build/vars";
import type { BotSpec } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { StepSelect } from "./buttons";
import { ConditionFields, VarText } from "./fields";
import { slotLabel, stepTitle } from "./labels";
import type { Screen } from "./shared";

/**
 * Логика бота на экране: ветки, доли, метки, счётчики, напоминание молчащему клиенту и повтор
 * живут в панели шага; слова клиента, «не понял», ссылки и списки имён — отдельной строкой ниже.
 */
interface Edit {
  s: Screen;
  spec: BotSpec;
  id: string;
  onChange: (next: BotSpec | null, problem?: string) => void;
  /** Открыть список шагов для этого выхода. */
  onNew: (slot: string) => void;
}

export const Small = ({
  children,
  danger,
  ...rest
}: { children: ReactNode; danger?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" className={`btn-ghost text-xs ${danger ? "text-danger" : ""}`} {...rest}>
    {children}
  </button>
);

/** Куда ведёт ветка: тот же выбор шага, что и у остальных выходов. */
function Goes({ s, spec, id, slot, to, onChange, onNew }: Edit & { slot: string; to: string }) {
  return (
    <label className="block">
      <span className="label">{s.t("builder.caseGoes")}</span>
      <StepSelect
        s={s}
        spec={spec}
        label={slotLabel(s.t, spec, spec.steps[id]!, slot, s.locale)}
        value={to}
        optional={false}
        onNew={() => onNew(slot)}
        onChange={(next) => onChange(linkTo(spec, id, slot, next))}
      />
    </label>
  );
}

/** Всё логическое, что есть у этого шага. */
export function StepLogic(p: Edit) {
  const { s, spec, id, onChange } = p;
  const step = spec.steps[id];
  switch (step?.type) {
    case "branch":
      return (
        <button
          type="button"
          className="btn-secondary text-xs"
          onClick={() => onChange(branchToCases(spec, id))}
        >
          {s.t("builder.branchMore")}
        </button>
      );
    case "choose":
      return <Cases {...p} />;
    case "random":
      return <Shares {...p} />;
    case "tag":
      return <Tags {...p} />;
    case "calc":
      return <Calc {...p} />;
    case "schedule":
      return <RepeatFields {...p} />;
    case undefined:
      return null;
    default:
      return waitsForClient(spec, id) ? <Nudge {...p} /> : null;
  }
}

function Cases(p: Edit) {
  const { s, spec, id, onChange } = p;
  const step = spec.steps[id];
  if (step?.type !== "choose") return null;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{s.t("builder.casesHint")}</p>
      {step.cases.map((c, i) => (
        <fieldset key={i} className="space-y-2 rounded-md border border-line p-3">
          <legend className="px-1 text-sm font-medium">
            {s.t("builder.slot.case", { n: i + 1 })}
          </legend>
          {c.if.length > 1 ? (
            <select
              className="input"
              aria-label={s.t("builder.caseMode")}
              value={c.mode}
              onChange={(e) =>
                onChange(setCaseMode(spec, id, i, e.target.value === "any" ? "any" : "all"))
              }
            >
              <option value="all">{s.t("builder.caseAll")}</option>
              <option value="any">{s.t("builder.caseAny")}</option>
            </select>
          ) : null}
          {c.if.map((rule, j) => (
            <div key={j} className={c.if.length > 1 ? "border-l-2 border-line pl-3" : ""}>
              <ConditionFields
                s={s}
                spec={spec}
                vars={caseVars(spec, id, rule)}
                now={rule}
                onChange={(next) => onChange(setRule(spec, id, i, j, next))}
              />
              {c.if.length > 1 ? (
                <Small danger onClick={() => onChange(removeRule(spec, id, i, j))}>
                  {s.t("builder.ruleRemove")}
                </Small>
              ) : null}
            </div>
          ))}
          {c.if.length < MAX_CASES ? (
            <Small onClick={() => onChange(addRule(spec, id, i))}>{s.t("builder.ruleAdd")}</Small>
          ) : null}
          <Goes {...p} slot={`case:${i}`} to={c.go} />
          {step.cases.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              <Small disabled={i === 0} onClick={() => onChange(moveCase(spec, id, i, -1))}>
                ↑ {s.t("builder.moveUp")}
              </Small>
              <Small
                disabled={i === step.cases.length - 1}
                onClick={() => onChange(moveCase(spec, id, i, 1))}
              >
                ↓ {s.t("builder.moveDown")}
              </Small>
              <Small danger onClick={() => onChange(removeCase(spec, id, i))}>
                {s.t("builder.caseRemove")}
              </Small>
            </div>
          ) : null}
        </fieldset>
      ))}
      {step.cases.length < MAX_CASES ? (
        <button
          type="button"
          className="btn-secondary text-xs"
          onClick={() => onChange(addCase(spec, id))}
        >
          {s.t("builder.caseAdd")}
        </button>
      ) : null}
    </div>
  );
}

function Shares(p: Edit) {
  const { s, spec, id, onChange } = p;
  const step = spec.steps[id];
  if (step?.type !== "random") return null;
  const part = percents(step.options.map((o) => o.share));
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{s.t("builder.randomHint")}</p>
      {step.options.map((o, i) => (
        <fieldset key={i} className="space-y-2 rounded-md border border-line p-3">
          <legend className="px-1 text-sm font-medium">
            {s.t("builder.slot.option", { n: i + 1 })}
          </legend>
          <label className="block">
            <span className="label">{s.t("builder.share", { n: part[i]! })}</span>
            <input
              type="number"
              className="input"
              min={1}
              max={100}
              value={o.share}
              onChange={(e) => {
                const next = setShare(spec, id, i, Number(e.target.value));
                if (next) onChange(next);
              }}
            />
          </label>
          <Goes {...p} slot={`option:${i}`} to={o.go} />
          {step.options.length > 2 ? (
            <Small danger onClick={() => onChange(removeOption(spec, id, i))}>
              {s.t("builder.caseRemove")}
            </Small>
          ) : null}
        </fieldset>
      ))}
      {step.options.length < MAX_CASES ? (
        <button
          type="button"
          className="btn-secondary text-xs"
          onClick={() => onChange(addOption(spec, id))}
        >
          {s.t("builder.caseAdd")}
        </button>
      ) : null}
    </div>
  );
}

/** Новое имя метки или счётчика. */
function NewName({
  s,
  spec,
  kind,
  onAdd,
}: {
  s: Screen;
  spec: BotSpec;
  kind: Named;
  onAdd: (next: { spec: BotSpec; key: string } | null) => void;
}) {
  const [name, setName] = useState("");
  const add = () => {
    onAdd(addName(spec, kind, name));
    setName("");
  };
  return (
    <div className="flex gap-2">
      <input
        className="input"
        maxLength={40}
        aria-label={s.t(kind === "tags" ? "builder.tagNew" : "builder.counterNew")}
        placeholder={s.t(kind === "tags" ? "builder.tagNew" : "builder.counterNew")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) add();
        }}
      />
      <button
        type="button"
        className="btn-secondary shrink-0 text-xs"
        disabled={!name.trim()}
        onClick={add}
      >
        {s.t("builder.nameAdd")}
      </button>
    </div>
  );
}

const TAG_DOES = ["", "add", "remove"] as const;

function Tags({ s, spec, id, onChange }: Edit) {
  const step = spec.steps[id];
  if (step?.type !== "tag") return null;
  const does = (key: string) =>
    step.add?.includes(key) ? "add" : step.remove?.includes(key) ? "remove" : "";
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted">{s.t("builder.tagHint")}</p>
      {Object.entries(spec.tags ?? {}).map(([key, name]) => (
        <label
          key={key}
          className="grid items-center gap-1 sm:grid-cols-[minmax(0,1fr)_10rem] sm:gap-2"
        >
          <span className="truncate text-sm">{name}</span>
          <select
            className="input"
            aria-label={name}
            value={does(key)}
            onChange={(e) =>
              onChange(
                setTag(spec, id, key, TAG_DOES.find((x) => x && x === e.target.value) || null),
              )
            }
          >
            {TAG_DOES.map((x) => (
              <option key={x} value={x}>
                {s.t(`builder.tagDoes.${x || "keep"}` as AdminKey)}
              </option>
            ))}
          </select>
        </label>
      ))}
      <NewName
        s={s}
        spec={spec}
        kind="tags"
        onAdd={(made) => onChange(made && setTag(made.spec, id, made.key, "add"))}
      />
    </div>
  );
}

const HOWS: Sum["how"][] = ["plus", "minus", "is", "formula"];

function Calc({ s, spec, id, onChange }: Edit) {
  const step = spec.steps[id];
  const sum = readSum(step);
  if (step?.type !== "calc" || !sum) return null;
  // Набираемую формулу держим у себя: недописанная не должна пропадать из поля.
  return (
    <CalcFields
      key={`${id}:${sum.how}`}
      {...{ s, spec, id, onChange }}
      set={step.set}
      sum={sum}
      onNew={() => undefined}
    />
  );
}

function CalcFields({ s, spec, id, onChange, set, sum }: Edit & { set: string; sum: Sum }) {
  const [by, setBy] = useState(sum.by);
  const numbers = varsBefore(spec, id).filter((v) => v.kind === "number");
  const good = by.trim() === sum.by || setSum(spec, id, { by }) !== null;
  return (
    <div className="space-y-2">
      <label className="block">
        <span className="label">{s.t("builder.counter")}</span>
        <select
          className="input"
          value={set}
          onChange={(e) => onChange(setSum(spec, id, { set: e.target.value }))}
        >
          {Object.entries(spec.counters ?? {}).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="label">{s.t("builder.sumHow")}</span>
        <select
          className="input"
          value={sum.how}
          onChange={(e) =>
            onChange(setSum(spec, id, { how: HOWS.find((x) => x === e.target.value) ?? "plus" }))
          }
        >
          {HOWS.map((x) => (
            <option key={x} value={x}>
              {s.t(`builder.sum.${x}` as AdminKey)}
            </option>
          ))}
        </select>
      </label>
      <VarText
        s={s}
        spec={spec}
        label={s.t(sum.how === "formula" ? "builder.sum.formula" : "builder.sumBy")}
        value={by}
        vars={numbers}
        hint={sum.how === "formula" ? s.t("builder.formulaHint") : undefined}
        onChange={(v) => {
          setBy(v);
          const next = setSum(spec, id, { by: v });
          if (next) onChange(next);
        }}
      />
      {good ? null : <p className="text-xs text-danger">{s.t("builder.issue.bad_formula")}</p>}
    </div>
  );
}

const unitOf = (min: number): Unit =>
  min % 1440 === 0 ? "days" : min % 60 === 0 ? "hours" : "minutes";

/** Клиент замолчал на этом шаге: через сколько и что написать. */
function Nudge(p: Edit) {
  const { s, spec, id, onChange } = p;
  const step = spec.steps[id];
  const nudge = step && "nudge" in step ? step.nudge : undefined;
  const unit = nudge ? unitOf(nudge.minutes) : "hours";
  const put = (amount: number, u: Unit) => {
    const next = setNudge(spec, id, amount * UNITS[u]);
    if (next) onChange(next);
  };
  return (
    <div className="space-y-2">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={!!nudge}
          onChange={(e) => onChange(setNudge(spec, id, e.target.checked ? 60 : null))}
        />
        {s.t("builder.nudge")}
      </label>
      {nudge ? (
        <div className="space-y-2 rounded-md border border-line p-3">
          <span className="label">{s.t("builder.nudgeAfter")}</span>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              className="input"
              min={1}
              aria-label={s.t("builder.nudgeAfter")}
              value={nudge.minutes / UNITS[unit]}
              onChange={(e) => put(Number(e.target.value), unit)}
            />
            <select
              className="input"
              aria-label={s.t("builder.unit")}
              value={unit}
              onChange={(e) => put(nudge.minutes / UNITS[unit], e.target.value as Unit)}
            >
              {Object.keys(UNITS).map((u) => (
                <option key={u} value={u}>
                  {s.t(`builder.unit.${u}` as AdminKey)}
                </option>
              ))}
            </select>
          </div>
          <Goes {...p} slot="nudge" to={nudge.run} />
          <p className="text-xs text-muted">{s.t("builder.nudgeHint")}</p>
        </div>
      ) : null}
    </div>
  );
}

const REPEATS: Repeat[] = ["day", "week", "month"];
const DAYS = [1, 2, 3, 4, 5, 6, 7];

function RepeatFields({ s, spec, id, onChange }: Edit) {
  const step = spec.steps[id];
  if (step?.type !== "schedule") return null;
  const { repeat, time, times } = step;
  return (
    <div className="space-y-2">
      <label className="block">
        <span className="label">{s.t("builder.repeat")}</span>
        <select
          className="input"
          value={repeat ?? ""}
          onChange={(e) =>
            onChange(
              setRepeat(spec, id, { repeat: REPEATS.find((x) => x === e.target.value) ?? null }),
            )
          }
        >
          <option value="">{s.t("builder.repeat.no")}</option>
          {REPEATS.map((x) => (
            <option key={x} value={x}>
              {s.t(`builder.repeat.${x}` as AdminKey)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="label">{s.t("builder.repeatTime")}</span>
          <input
            type="time"
            className="input"
            value={time ?? ""}
            onChange={(e) => onChange(setRepeat(spec, id, { time: e.target.value || null }))}
          />
        </label>
        {repeat === "week" ? (
          <label className="block">
            <span className="label">{s.t("builder.repeatDay")}</span>
            <select
              className="input"
              value={step.weekday ?? 1}
              onChange={(e) => onChange(setRepeat(spec, id, { weekday: Number(e.target.value) }))}
            >
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {s.t(`builder.day.${d}` as AdminKey)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {repeat ? (
          <label className="block">
            <span className="label">{s.t("builder.repeatTimes")}</span>
            <input
              type="number"
              className="input"
              min={1}
              max={365}
              placeholder={s.t("builder.unlimited")}
              value={times ?? ""}
              onChange={(e) => {
                const next = setRepeat(spec, id, {
                  times: e.target.value === "" ? null : Number(e.target.value),
                });
                if (next) onChange(next);
              }}
            />
          </label>
        ) : null}
      </div>
      {repeat ? <p className="text-xs text-muted">{s.t("builder.repeatHint")}</p> : null}
    </div>
  );
}

/* ─── Для всего бота ──────────────────────────────────────────────────────────────────── */

export interface PanelProps {
  s: Screen;
  spec: BotSpec;
  onChange: (next: BotSpec | null, problem?: string) => void;
  onSelect: (id: string) => void;
}

export const Fold = ({ title, children }: { title: string; children: ReactNode }) => (
  <details className="rounded-lg border border-line px-3 py-2">
    <summary className="cursor-pointer text-sm">{title}</summary>
    <div className="mt-2 max-w-xl space-y-3 pb-1">{children}</div>
  </details>
);

/** Поле, которое уходит в описание, когда его дописали. */
export function Line({
  value,
  label,
  onSave,
  max,
  auto,
}: {
  value: string;
  label: string;
  onSave: (v: string) => void;
  max?: number;
  auto?: boolean;
}) {
  return (
    <input
      key={value}
      className="input"
      aria-label={label}
      maxLength={max}
      autoCapitalize={auto === false ? "none" : undefined}
      defaultValue={value}
      onBlur={(e) => (e.target.value.trim() === value ? undefined : onSave(e.target.value))}
    />
  );
}

/** На что бот отвечает без кнопок: слова, непонятое, ссылки; и имена меток со счётчиками. */
export function LogicPanel(p: PanelProps) {
  const { s, spec, onChange, onSelect } = p;
  const [phrase, setPhrase] = useState("");
  const words = spec.words ?? [];
  const wordsAdd = () => {
    const made = addWords(spec, phrase, null);
    onChange(made?.spec ?? null, s.t("builder.wordsBad"));
    if (!made) return;
    setPhrase("");
    onSelect(made.go);
  };
  return (
    <>
      <Fold title={s.t("builder.words")}>
        <p className="text-xs text-muted">{s.t("builder.wordsHint")}</p>
        {words.map((w, i) => (
          <div key={i} className="space-y-2 rounded-md border border-line p-3">
            <Line
              label={s.t("builder.wordsAny")}
              value={w.any.join(", ")}
              onSave={(v) => onChange(setWords(spec, i, { phrases: v }), s.t("builder.wordsBad"))}
            />
            <StepSelect
              s={s}
              spec={spec}
              label={s.t("builder.wordsGo")}
              value={w.go}
              optional={false}
              onChange={(to) => (to ? onChange(setWords(spec, i, { go: to })) : undefined)}
            />
            <div className="flex flex-wrap gap-2">
              <Small onClick={() => onSelect(w.go)}>{s.t("builder.openStep")}</Small>
              <Small danger onClick={() => onChange(removeWords(spec, i))}>
                {s.t("builder.drop")}
              </Small>
            </div>
          </div>
        ))}
        <div className="flex gap-2">
          <input
            className="input"
            aria-label={s.t("builder.wordsNew")}
            placeholder={s.t("builder.wordsNew")}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
          />
          <button
            type="button"
            className="btn-secondary shrink-0 text-xs"
            disabled={!phrase.trim()}
            onClick={wordsAdd}
          >
            {s.t("builder.wordsAdd")}
          </button>
        </div>
        <div className="space-y-2 border-t border-line pt-3">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={!!spec.fallback}
              onChange={(e) => {
                const next = setFallback(spec, e.target.checked ? true : null);
                onChange(next);
                if (next?.fallback) onSelect(next.fallback);
              }}
            />
            {s.t("builder.fallback")}
          </label>
          {spec.fallback ? (
            <>
              <StepSelect
                s={s}
                spec={spec}
                label={s.t("builder.fallback")}
                value={spec.fallback}
                optional={false}
                onChange={(to) => (to ? onChange(setFallback(spec, to)) : undefined)}
              />
              <Small onClick={() => onSelect(spec.fallback!)}>{s.t("builder.openStep")}</Small>
            </>
          ) : null}
          {(["understand", ...(s.hear || spec.ai?.hear ? ["hear" as const] : [])] as const).map(
            (key) => (
              <label key={key} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={spec.ai?.[key] === true}
                  onChange={(e) => onChange(setAiHelp(spec, key, e.target.checked))}
                />
                <span>
                  {s.t(`builder.ai.${key}`)}
                  <span className="block text-xs text-muted">{s.t(`builder.ai.${key}Hint`)}</span>
                </span>
              </label>
            ),
          )}
          {spec.ai ? <AiLocked ai={s.ai} s={s} /> : null}
        </div>
      </Fold>
      <Links {...p} />
      <Fold title={s.t("builder.names")}>
        <p className="text-xs text-muted">{s.t("builder.namesHint")}</p>
        <Names {...p} kind="tags" />
        <Names {...p} kind="counters" />
      </Fold>
    </>
  );
}

function Links({ s, spec, onChange }: PanelProps) {
  const [code, setCode] = useState("");
  const tags = Object.entries(spec.tags ?? {});
  return (
    <Fold title={s.t("builder.startLinks")}>
      <p className="text-xs text-muted">{s.t("builder.linksHint")}</p>
      {Object.entries(spec.links ?? {}).map(([key, l]) => (
        <div key={key} className="space-y-2 rounded-md border border-line p-3">
          <Line
            label={s.t("builder.linkCode")}
            value={key}
            max={64}
            auto={false}
            onSave={(v) =>
              onChange(putLink(spec, key, { ...l, code: v }), s.t("builder.linkCodeBad"))
            }
          />
          <code className="block break-all text-xs text-muted">
            {`t.me/${s.t("builder.linkBot")}?start=${key}`}
          </code>
          <StepSelect
            s={s}
            spec={spec}
            label={s.t("builder.linkGo")}
            value={l.go}
            optional={false}
            onChange={(to) =>
              to ? onChange(putLink(spec, key, { ...l, code: key, go: to })) : undefined
            }
          />
          {tags.length ? (
            <select
              className="input"
              aria-label={s.t("builder.linkTag")}
              value={l.tag ?? ""}
              onChange={(e) =>
                onChange(putLink(spec, key, { ...l, code: key, tag: e.target.value || null }))
              }
            >
              <option value="">{s.t("builder.linkNoTag")}</option>
              {tags.map(([k, name]) => (
                <option key={k} value={k}>
                  {s.t("builder.linkPutTag", { name })}
                </option>
              ))}
            </select>
          ) : null}
          <Small danger onClick={() => onChange(removeLink(spec, key))}>
            {s.t("builder.drop")}
          </Small>
        </div>
      ))}
      <div className="flex gap-2">
        <input
          className="input"
          autoCapitalize="none"
          maxLength={64}
          aria-label={s.t("builder.linkNew")}
          placeholder={s.t("builder.linkNew")}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button
          type="button"
          className="btn-secondary shrink-0 text-xs"
          disabled={!code.trim()}
          onClick={() => {
            const next = putNewLink(spec, code);
            onChange(next, s.t("builder.linkCodeBad"));
            if (next) setCode("");
          }}
        >
          {s.t("builder.linkAdd")}
        </button>
      </div>
    </Fold>
  );
}

function Names({ s, spec, onChange, onSelect, kind }: PanelProps & { kind: Named }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">
        {s.t(kind === "tags" ? "builder.tags" : "builder.counters")}
      </h3>
      {Object.entries(spec[kind] ?? {}).map(([key, name]) => {
        const users = nameUsers(spec, kind, key);
        return (
          <div key={key}>
            <div className="flex gap-2">
              <Line
                label={name}
                value={name}
                max={40}
                onSave={(v) => onChange(rename(spec, kind, key, v), s.t("builder.nameBad"))}
              />
              <button
                type="button"
                className="btn-ghost shrink-0 text-xs"
                aria-label={`${s.t("builder.drop")}: ${name}`}
                onClick={() => onChange(removeName(spec, kind, key), s.t("builder.nameUsed"))}
              >
                ✕
              </button>
            </div>
            {users.length ? (
              <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-muted">
                {s.t("builder.nameWhere")}
                {users.map((id) => (
                  <button key={id} type="button" className="underline" onClick={() => onSelect(id)}>
                    {stepTitle(s.t, spec, id, s.locale)}
                  </button>
                ))}
              </p>
            ) : null}
          </div>
        );
      })}
      <NewName
        s={s}
        spec={spec}
        kind={kind}
        onAdd={(made) => onChange(made?.spec ?? null, s.t("builder.nameBad"))}
      />
    </div>
  );
}
