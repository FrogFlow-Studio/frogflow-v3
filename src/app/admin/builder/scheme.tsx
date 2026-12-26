import { useState } from "react";
import {
  blankLangs,
  moveDown,
  moveUp,
  removeStep,
  stepLinks,
  stepOrder,
} from "@/core/builder/build/edit";
import { addUrlButton, linkTo, setCommand, stepCommand } from "@/core/builder/build/settings";
import {
  addButton,
  everyLang,
  MAX_BUTTONS,
  removeButton,
  setButtonText,
  setText,
} from "@/core/builder/build/screen";
import { hasRoomForButton, NEW_BUTTON } from "@/core/builder/build/palette";
import { varsBefore } from "@/core/builder/build/vars";
import type { BotSpec, Lang, Step } from "@/core/builder/spec";
import { Badge, Card } from "@/app/ui";
import { Choices, Condition, LangTabs, QuizEditor, StepSettings, VarText } from "./fields";
import { pickText, slotLabel, stepKind, stepTitle } from "./labels";
import { usualPlace, type Place } from "./palette";
import type { Screen } from "./shared";

/** Шаги так, как идёт клиент: от начала вглубь, недостижимые в конце. */
export function StepList({
  s,
  spec,
  selected,
  onSelect,
  onAdd,
  blankSteps,
}: {
  s: Screen;
  spec: BotSpec;
  selected: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
  blankSteps: string[];
}) {
  const order = stepOrder(spec);
  const unfilled = new Set(blankSteps);
  return (
    <Card title={s.t("builder.steps")} className="self-start">
      <ol className="-mx-2 space-y-0.5">
        {order.map(({ id, depth }) => {
          const step = spec.steps[id]!;
          const on = id === selected;
          return (
            <li key={id}>
              <button
                type="button"
                aria-current={on ? "step" : undefined}
                onClick={() => onSelect(id)}
                className={`w-full rounded-md px-2 py-1.5 text-left text-sm ${on ? "bg-accent/10 ring-1 ring-accent/40" : "hover:bg-surface-2"}`}
                style={{ paddingLeft: `${0.5 + Math.min(depth ?? 0, 6) * 0.5}rem` }}
              >
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <span>{stepKind(s.t, step)}</span>
                  {id === spec.start ? (
                    <Badge tone="accent">{s.t("builder.startMark")}</Badge>
                  ) : null}
                  {unfilled.has(id) ? <Badge tone="warn">{s.t("builder.blank")}</Badge> : null}
                  {depth === null ? <Badge tone="danger">{s.t("builder.lostMark")}</Badge> : null}
                </span>
                <span className="block truncate">{stepTitle(s.t, spec, id, s.locale)}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn-primary mt-3 w-full" onClick={onAdd}>
        {s.t("builder.addStep")}
      </button>
    </Card>
  );
}

const NEW = "\0new";
const SITE = "\0url";

/** Куда ведёт выход: готовый шаг, новый шаг или никуда. */
function StepSelect({
  s,
  spec,
  value,
  optional,
  label,
  site,
  onChange,
  onNew,
}: {
  s: Screen;
  spec: BotSpec;
  value: string | null;
  optional: boolean;
  label: string;
  /** Ещё и ссылка на сайт: её подписью. */
  site?: string;
  onChange: (to: string | null) => void;
  onNew?: () => void;
}) {
  return (
    <select
      className="input"
      aria-label={label}
      value={value ?? ""}
      onChange={(e) =>
        e.target.value === NEW && onNew ? onNew() : onChange(e.target.value || null)
      }
    >
      {optional || value === null ? <option value="">{s.t("builder.nowhere")}</option> : null}
      {onNew ? <option value={NEW}>{s.t("builder.newStep")}</option> : null}
      {site ? <option value={SITE}>{site}</option> : null}
      {stepOrder(spec).map(({ id }) => (
        <option key={id} value={id}>
          {stepKind(s.t, spec.steps[id]!)}: {stepTitle(s.t, spec, id, s.locale)}
        </option>
      ))}
    </select>
  );
}

interface PanelProps {
  s: Screen;
  spec: BotSpec;
  id: string | null;
  lang: Lang;
  setLang: (l: Lang) => void;
  onChange: (next: BotSpec | null, problem?: string) => void;
  onSelect: (id: string | null) => void;
  /** Открыть список шагов, которые можно поставить сюда. */
  onAdd: (place: Place | null) => void;
}

/** Кнопки сообщения: подпись, куда ведёт, новая кнопка с новым шагом, готовым или сайтом. */
function Buttons({
  s,
  spec,
  id,
  step,
  lang,
  onChange,
  onAdd,
}: Omit<PanelProps, "id" | "setLang" | "onSelect"> & {
  id: string;
  step: Extract<Step, { type: "message" }>;
}) {
  const [text, setBtnText] = useState("");
  const [go, setGo] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const main = spec.bot.defaultLanguage;
  const buttons = step.buttons ?? [];
  return (
    <div>
      <span className="label">{s.t("builder.buttons")}</span>
      <div className="space-y-2">
        {buttons.map((b, i) => (
          <div key={i} className="flex gap-2 rounded-md border border-line p-2">
            <div className="min-w-0 flex-1 space-y-2">
              <input
                className="input"
                aria-label={s.t("builder.buttonText")}
                value={b.text[lang] ?? ""}
                placeholder={pickText(b.text, s.locale, main)}
                onChange={(e) => onChange(setButtonText(spec, id, i, lang, e.target.value))}
              />
              {b.go ? (
                <StepSelect
                  s={s}
                  spec={spec}
                  label={s.t("builder.buttonGoes")}
                  value={b.go}
                  optional={false}
                  onNew={() => onAdd({ after: id, slot: `button:${i}` })}
                  onChange={(to) =>
                    to ? onChange(linkTo(spec, id, `button:${i}`, to)) : undefined
                  }
                />
              ) : (
                <span className="block truncate text-xs text-muted">{b.url}</span>
              )}
            </div>
            <button
              type="button"
              className="btn-ghost shrink-0 self-start text-xs"
              aria-label={s.t("builder.removeButton")}
              onClick={() => onChange(removeButton(spec, id, i))}
            >
              ✕
            </button>
          </div>
        ))}
        {buttons.length < MAX_BUTTONS ? (
          <details className="rounded-md border border-dashed border-line p-2">
            <summary className="cursor-pointer text-sm">{s.t("builder.addButton")}</summary>
            <div className="mt-2 space-y-2">
              <input
                className="input"
                value={text}
                aria-label={s.t("builder.buttonText")}
                placeholder={s.t("builder.buttonText")}
                onChange={(e) => setBtnText(e.target.value)}
              />
              <StepSelect
                s={s}
                spec={spec}
                label={s.t("builder.buttonGoes")}
                value={go}
                optional
                site={s.t("builder.buttonUrl")}
                onNew={() => onAdd({ after: id, slot: NEW_BUTTON })}
                onChange={setGo}
              />
              {go === SITE ? (
                <input
                  className="input"
                  inputMode="url"
                  value={url}
                  aria-label={s.t("builder.buttonUrl")}
                  placeholder="https://"
                  onChange={(e) => setUrl(e.target.value)}
                />
              ) : null}
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={!text.trim() || !go || (go === SITE && !url.trim())}
                onClick={() => {
                  const words = everyLang(spec, text.trim());
                  const next =
                    go === SITE
                      ? addUrlButton(spec, id, words, url)
                      : addButton(spec, id, words, go!);
                  onChange(next, go === SITE ? s.t("builder.buttonUrlHint") : undefined);
                  if (!next) return;
                  setBtnText("");
                  setGo(null);
                  setUrl("");
                }}
              >
                {s.t("builder.add")}
              </button>
            </div>
          </details>
        ) : null}
      </div>
    </div>
  );
}

/** Всё, что владелец меняет в шаге сам: текст, кнопки, варианты, настройки блока, куда дальше. */
export function StepPanel({ s, spec, id, lang, setLang, onChange, onSelect, onAdd }: PanelProps) {
  const step = id ? spec.steps[id] : undefined;
  if (!id || !step)
    return (
      <Card>
        <p className="text-sm text-muted">{s.t("builder.pickStep")}</p>
      </Card>
    );
  const main = spec.bot.defaultLanguage;
  const plain = stepLinks(step).filter((l) => !l.slot.startsWith("button:"));
  const text = "text" in step && step.text ? (step.text[lang] ?? "") : null;
  const edit = { s, spec, id, lang, onChange };
  const choices =
    step.type === "poll" ? step.options : step.type === "ask" ? (step.choices ?? null) : null;
  const below = usualPlace(spec, id);
  return (
    <Card title={stepKind(s.t, step)}>
      <div className="space-y-4">
        <LangTabs spec={spec} lang={lang} setLang={setLang} blank={blankLangs(step)} />
        {text !== null ? (
          <VarText
            s={s}
            spec={spec}
            long
            label={s.t("builder.text")}
            value={text}
            placeholder={pickText("text" in step ? step.text : null, s.locale, main)}
            vars={varsBefore(spec, id).filter((v) => v.kind !== "photo")}
            onChange={(v) => onChange(setText(spec, id, lang, v))}
          />
        ) : null}
        {step.type === "message" ? <Buttons {...edit} step={step} onAdd={onAdd} /> : null}
        {choices ? <Choices {...edit} list={choices} /> : null}
        <Condition {...edit} />
        <QuizEditor {...edit} />
        <StepSettings {...edit} />
        {plain.length ? (
          <div>
            <span className="label">{s.t("builder.links")}</span>
            <div className="space-y-2">
              {plain.map((l) => {
                const label = slotLabel(s.t, spec, step, l.slot, s.locale);
                return (
                  <div
                    key={l.slot}
                    className="grid items-center gap-1 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-2"
                  >
                    <span className="text-xs text-muted">{label}</span>
                    <StepSelect
                      s={s}
                      spec={spec}
                      label={label}
                      value={l.to}
                      optional={l.optional}
                      onNew={() => onAdd({ after: id, slot: l.slot })}
                      onChange={(to) => onChange(linkTo(spec, id, l.slot, to))}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
        {["message", "ask", "poll", "pick", "block"].includes(step.type) ? (
          <label className="block">
            <span className="label">{s.t("builder.command")}</span>
            <span className="flex items-center gap-1">
              <span className="text-muted">/</span>
              <input
                key={`${id}:${stepCommand(spec, id)}`}
                className="input"
                autoCapitalize="none"
                maxLength={32}
                defaultValue={stepCommand(spec, id)}
                onBlur={(e) =>
                  e.target.value.trim() === stepCommand(spec, id)
                    ? undefined
                    : onChange(setCommand(spec, id, e.target.value), s.t("builder.commandHint"))
                }
              />
            </span>
            <span className="mt-1 block text-xs text-muted">{s.t("builder.commandHint")}</span>
          </label>
        ) : null}
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          {below || hasRoomForButton(step) ? (
            <button type="button" className="btn-primary" onClick={() => onAdd(below)}>
              {s.t("builder.addAfterThis")}
            </button>
          ) : null}
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => onChange(moveUp(spec, id))}
          >
            ↑ {s.t("builder.moveUp")}
          </button>
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => onChange(moveDown(spec, id))}
          >
            ↓ {s.t("builder.moveDown")}
          </button>
          <button
            type="button"
            className="btn-ghost text-xs text-danger"
            onClick={() => {
              if (!window.confirm(s.t("builder.removeConfirm"))) return;
              const out = removeStep(spec, id);
              onChange(out);
              if (out) onSelect(null);
            }}
          >
            {s.t("builder.remove")}
          </button>
        </div>
      </div>
    </Card>
  );
}
