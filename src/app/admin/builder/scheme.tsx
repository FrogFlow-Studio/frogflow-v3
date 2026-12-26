import { textSize } from "@/core/builder/build/media";
import {
  blankLangs,
  moveDown,
  moveUp,
  removeStep,
  stepLinks,
  stepOrder,
} from "@/core/builder/build/edit";
import { linkTo, setCommand, stepCommand } from "@/core/builder/build/settings";
import { setText } from "@/core/builder/build/screen";
import { hasRoomForButton } from "@/core/builder/build/palette";
import { varsBefore } from "@/core/builder/build/vars";
import type { BotSpec, Lang } from "@/core/builder/spec";
import { Badge, Card } from "@/app/ui";
import { Choices, Condition, LangTabs, QuizEditor, StepSettings, VarText } from "./fields";
import { ButtonsEditor, StepSelect } from "./buttons";
import { StepLogic } from "./logic";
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
          const kind = stepKind(s.t, step);
          const title = stepTitle(s.t, spec, id, s.locale);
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
                  <span className={title === kind ? "text-sm text-fg" : ""}>{kind}</span>
                  {id === spec.start ? (
                    <Badge tone="accent">{s.t("builder.startMark")}</Badge>
                  ) : null}
                  {unfilled.has(id) ? <Badge tone="warn">{s.t("builder.blank")}</Badge> : null}
                  {depth === null ? <Badge tone="danger">{s.t("builder.lostMark")}</Badge> : null}
                </span>
                {title === kind ? null : <span className="block truncate">{title}</span>}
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

/** Где работает оформление слов; вопрос опроса Telegram показывает простым текстом. */
const RICH = ["message", "ask", "review", "form", "pick", "cards", "handoff", "end"];

/** Клиент этих шагов не видит: переводить в них нечего. */
const NO_TEXT = new Set([
  "branch",
  "choose",
  "random",
  "tag",
  "calc",
  "call",
  "schedule",
  "unschedule",
]);

/** Эти выходы показаны там же, где их настраивают: у кнопки, у ветки, у напоминания. */
const OWN_SLOT = /^(button:|case:|option:|nudge$)/;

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
  const plain = stepLinks(step).filter((l) => !OWN_SLOT.test(l.slot));
  const text = "text" in step && step.text ? (step.text[lang] ?? "") : null;
  const edit = { s, spec, id, lang, onChange };
  const choices =
    step.type === "poll" ? step.options : step.type === "ask" ? (step.choices ?? null) : null;
  const below = usualPlace(spec, id);
  return (
    <Card title={stepKind(s.t, step)}>
      <div className="space-y-4">
        {NO_TEXT.has(step.type) ? null : (
          <LangTabs spec={spec} lang={lang} setLang={setLang} blank={blankLangs(step)} />
        )}
        {text !== null ? (
          <VarText
            s={s}
            spec={spec}
            long
            rich={RICH.includes(step.type)}
            size={{ ...textSize(step, text), caption: step.type === "message" }}
            label={s.t("builder.text")}
            value={text}
            placeholder={pickText("text" in step ? step.text : null, s.locale, main)}
            vars={varsBefore(spec, id).filter((v) => v.kind !== "photo")}
            onChange={(v) => onChange(setText(spec, id, lang, v))}
          />
        ) : null}
        {step.type === "message" ? <ButtonsEditor {...edit} step={step} onAdd={onAdd} /> : null}
        {choices ? <Choices {...edit} list={choices} /> : null}
        <Condition {...edit} />
        <QuizEditor {...edit} />
        <StepSettings {...edit} />
        <StepLogic {...edit} onNew={(slot) => onAdd({ after: id, slot })} />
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
        {[
          "message",
          "ask",
          "review",
          "form",
          "poll",
          "pick",
          "cards",
          "place",
          "contact",
          "block",
        ].includes(step.type) ? (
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
