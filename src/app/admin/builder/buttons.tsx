import { useState, type DragEvent, type ReactNode } from "react";
import {
  actionOf,
  addButton,
  addMenuButton,
  duplicateButton,
  MAX_BUTTONS,
  moveButton,
  moveMenuButton,
  remembers,
  removeButton,
  removeMenuButton,
  setButtonAction,
  setButtonIcon,
  setButtonStyle,
  setButtonText,
  setButtonWhen,
  setMenuButton,
  setMenuText,
  setRemember,
  type ActionKind,
  type ButtonAction,
  type Drop,
  type Side,
} from "@/core/builder/build/buttons";
import { stepOrder } from "@/core/builder/build/edit";
import { NEW_BUTTON } from "@/core/builder/build/palette";
import { everyLang } from "@/core/builder/build/screen";
import { buttonVars } from "@/core/builder/build/settings";
import { varsBefore } from "@/core/builder/build/vars";
import type { BotSpec, Button, Lang, LocalText, Step } from "@/core/builder/spec";
import { buttonRows } from "@/core/builder/spec/buttons";
import type { AdminKey } from "@/app/i18n/admin";
import { ConditionFields, LangTabs, VarText } from "./fields";
import { pickText, stepKind, stepTitle } from "./labels";
import type { Place } from "./palette";
import type { Screen } from "./shared";

const NEW = "\0new";
const act = (kind: string) => `\0${kind}`;
/** Действия, у которых нет шага. */
const ACTIONS = ["back", "url", "app", "copy", "share"] as const;
type Plain = (typeof ACTIONS)[number];

/** Куда ведёт выход: готовый шаг, новый шаг, действие кнопки или никуда. */
export function StepSelect({
  s,
  spec,
  value,
  optional,
  label,
  actions,
  onChange,
  onNew,
  onAction,
}: {
  s: Screen;
  spec: BotSpec;
  value: string | null;
  optional: boolean;
  label: string;
  /** Кнопка сообщения умеет не только открыть шаг. */
  actions?: boolean;
  onChange: (to: string | null) => void;
  onNew?: () => void;
  onAction?: (kind: Plain) => void;
}) {
  const fresh = onNew ? <option value={NEW}>{s.t("builder.newStep")}</option> : null;
  const steps = stepOrder(spec).map(({ id }) => (
    <option key={id} value={id}>
      {actions && id === spec.start ? s.t("builder.act.start") : stepKind(s.t, spec.steps[id]!)}:{" "}
      {stepTitle(s.t, spec, id, s.locale)}
    </option>
  ));
  return (
    <select
      className="input"
      aria-label={label}
      value={value ?? ""}
      onChange={(e) => {
        const v = e.target.value;
        const kind = ACTIONS.find((k) => act(k) === v);
        if (v === NEW) onNew?.();
        else if (kind) onAction?.(kind);
        else onChange(v || null);
      }}
    >
      {optional || value === null ? (
        <option value="">{s.t(actions ? "builder.buttonDoes" : "builder.nowhere")}</option>
      ) : null}
      {actions ? (
        <>
          <optgroup label={s.t("builder.buttonActions")}>
            {fresh}
            {ACTIONS.map((k) => (
              <option key={k} value={act(k)}>
                {s.t(`builder.act.${k}` as AdminKey)}
              </option>
            ))}
          </optgroup>
          <optgroup label={s.t("builder.buttonSteps")}>{steps}</optgroup>
        </>
      ) : (
        <>
          {fresh}
          {steps}
        </>
      )}
    </select>
  );
}

const LOOK: Record<NonNullable<Button["style"]>, string> = {
  // Синий самого Telegram: фирменный цвет панели зелёный.
  primary: "bg-[#2481cc] text-white",
  success: "bg-ok text-white",
  danger: "bg-danger text-white",
};
const STYLES = [null, "primary", "success", "danger"] as const;
const MARK: Partial<Record<ActionKind, string>> = { url: "↗", app: "▣", copy: "⧉", share: "➦" };

interface Chip {
  text: string;
  look?: string;
  /** Кнопка с условием: клиент видит её не всегда. */
  faint?: boolean;
}

/** Кнопки рядами, как в Telegram: нажать — выбрать, перетащить — переставить. */
function Keyboard({
  rows,
  selected,
  onSelect,
  onDrop,
}: {
  rows: Chip[][];
  selected: number | null;
  onSelect: (i: number | null) => void;
  onDrop: (from: number, to: Drop) => void;
}) {
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<Drop | null>(null);
  const end = () => {
    setFrom(null);
    setOver(null);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    if (from !== null && over) onDrop(from, over);
    end();
  };
  /** Щель между рядами: сюда кладут кнопку отдельным рядом. */
  const gap = (row: number) => (
    <div
      key={`gap${row}`}
      className={`h-1.5 rounded ${over && "row" in over && over.row === row ? "bg-accent" : ""}`}
      onDragOver={(e) => {
        if (from === null) return;
        e.preventDefault();
        setOver({ row });
      }}
      onDrop={drop}
    />
  );
  let n = 0;
  return (
    <div className="rounded-lg bg-surface-2 px-2 py-0.5">
      {gap(0)}
      {rows.flatMap((row, r) => [
        <div key={r} className="flex gap-1.5">
          {row.map((b) => {
            const i = n++;
            const at = over && "at" in over && over.at === i ? over : null;
            return (
              <button
                key={i}
                type="button"
                draggable
                aria-pressed={i === selected}
                className={`min-w-0 flex-1 cursor-grab truncate rounded-md border px-2 py-2 text-center text-sm ${b.look ?? "bg-surface"} ${b.faint ? "border-dashed border-fg/50" : "border-line"} ${i === selected ? "ring-2 ring-accent ring-offset-1" : ""} ${from === i ? "opacity-40" : ""} ${at ? (at.after ? "shadow-[4px_0_0_0_var(--color-accent)]" : "shadow-[-4px_0_0_0_var(--color-accent)]") : ""}`}
                onClick={() => onSelect(i === selected ? null : i)}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  // Firefox не начинает перетаскивание без данных.
                  e.dataTransfer.setData("text/plain", b.text);
                  setFrom(i);
                }}
                onDragOver={(e) => {
                  if (from === null || from === i) return;
                  e.preventDefault();
                  const box = e.currentTarget.getBoundingClientRect();
                  setOver({ at: i, after: e.clientX > box.left + box.width / 2 });
                }}
                onDrop={drop}
                onDragEnd={end}
              >
                {b.text || "…"}
              </button>
            );
          })}
        </div>,
        gap(r + 1),
      ])}
    </div>
  );
}

const SIDES: Array<[Side, string]> = [
  ["left", "←"],
  ["right", "→"],
  ["up", "↑"],
  ["down", "↓"],
];

/** Стрелки: то же, что перетаскивание, но пальцем и с клавиатуры. */
function Arrows({
  s,
  can,
  onMove,
}: {
  s: Screen;
  can: (side: Side) => boolean;
  onMove: (side: Side) => void;
}) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={s.t("builder.buttonPlace")}>
      {SIDES.map(([side, sign]) => (
        <button
          key={side}
          type="button"
          className="btn-secondary min-w-10 px-2"
          aria-label={s.t(`builder.move.${side}` as AdminKey)}
          title={s.t(`builder.move.${side}` as AdminKey)}
          disabled={!can(side)}
          onClick={() => onMove(side)}
        >
          {sign}
        </button>
      ))}
    </div>
  );
}

/** Адрес сайта или страницы: уходит в описание, когда его дописали. */
function Address({
  s,
  value,
  onDone,
}: {
  s: Screen;
  value: string;
  onDone: (url: string) => void;
}) {
  return (
    <label className="block">
      <span className="label">{s.t("builder.buttonAddress")}</span>
      <input
        key={value}
        className="input"
        inputMode="url"
        autoCapitalize="none"
        placeholder="https://"
        defaultValue={value}
        onBlur={(e) => {
          const url = e.target.value.trim();
          if (url && url !== value) onDone(url);
        }}
        onKeyDown={(e) => (e.key === "Enter" ? e.currentTarget.blur() : undefined)}
      />
      <span className="mt-1 block text-xs text-muted">{s.t("builder.buttonUrlHint")}</span>
    </label>
  );
}

const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-2">{children}</div>
);

interface EditorProps {
  s: Screen;
  spec: BotSpec;
  id: string;
  lang: Lang;
  onChange: (next: BotSpec | null, problem?: string) => void;
}

/** Всё об одной кнопке: подпись, действие, цвет, место, условие. */
function ButtonFields({
  s,
  spec,
  id,
  lang,
  b,
  index,
  onChange,
  onAdd,
  onSelect,
}: EditorProps & {
  b: Button;
  index: number;
  onAdd: (place: Place) => void;
  onSelect: (i: number | null) => void;
}) {
  // Сайт выбран, а адреса ещё нет: прежнее действие остаётся, пока адрес не впишут.
  const [asked, setAsked] = useState<"url" | "app" | null>(null);
  const main = spec.bot.defaultLanguage;
  const now = actionOf(b);
  const shown = asked ?? now;
  const vars = buttonVars(spec, b.when);
  const move = (side: Side) => moveButton(spec, id, index, side);
  const address = (kind: "url" | "app", url: string) => {
    const next = setButtonAction(spec, id, index, { kind, url });
    onChange(next, s.t("builder.buttonUrlHint"));
    if (next) setAsked(null);
  };
  const words = now === "copy" || now === "share" ? now : null;
  return (
    <div className="space-y-3 rounded-md border border-line p-3">
      <label className="block">
        <span className="label">{s.t("builder.buttonText")}</span>
        <input
          className="input"
          value={b.text[lang] ?? ""}
          placeholder={pickText(b.text, s.locale, main)}
          onChange={(e) => onChange(setButtonText(spec, id, index, lang, e.target.value))}
        />
      </label>
      <div>
        <span className="label">{s.t("builder.buttonDoes")}</span>
        <StepSelect
          s={s}
          spec={spec}
          label={s.t("builder.buttonDoes")}
          value={shown === "go" ? (b.go ?? null) : act(shown)}
          optional={false}
          actions
          onNew={() => onAdd({ after: id, slot: b.go ? `button:${index}` : NEW_BUTTON })}
          onChange={(to) => {
            setAsked(null);
            if (to) onChange(setButtonAction(spec, id, index, { kind: "go", to }));
          }}
          onAction={(kind) => {
            const url = b.url ?? b.app;
            if (kind !== "url" && kind !== "app") {
              setAsked(null);
              onChange(setButtonAction(spec, id, index, { kind }));
            } else if (url) address(kind, url);
            else setAsked(kind);
          }}
        />
      </div>
      {shown === "url" || shown === "app" ? (
        <Address
          s={s}
          value={asked ? "" : (b.url ?? b.app ?? "")}
          onDone={(url) => address(shown, url)}
        />
      ) : null}
      {words && !asked ? (
        <VarText
          s={s}
          spec={spec}
          label={s.t(words === "copy" ? "builder.buttonCopy" : "builder.buttonShare")}
          value={b[words]?.[lang] ?? ""}
          placeholder={pickText(b[words], s.locale, main)}
          vars={varsBefore(spec, id).filter((v) => v.kind !== "photo")}
          {...(words === "share" ? { hint: s.t("builder.buttonShareHint") } : {})}
          onChange={(v) => onChange(setButtonText(spec, id, index, lang, v, words))}
        />
      ) : null}
      <Row>
        <div className="flex gap-1.5" role="group" aria-label={s.t("builder.buttonColor")}>
          {STYLES.map((style) => {
            const name = s.t(`builder.color.${style ?? "none"}` as AdminKey);
            const on = (b.style ?? null) === style;
            return (
              <button
                key={style ?? "none"}
                type="button"
                aria-label={name}
                aria-pressed={on}
                title={name}
                className={`h-8 w-8 rounded-full border border-line ${style ? LOOK[style] : "bg-surface-2"} ${on ? "ring-2 ring-accent ring-offset-2" : ""}`}
                onClick={() => onChange(setButtonStyle(spec, id, index, style))}
              />
            );
          })}
        </div>
        <Arrows
          s={s}
          can={(side) => move(side) !== null}
          onMove={(side) => {
            const next = move(side);
            if (!next) return;
            onChange(next.spec);
            onSelect(next.index);
          }}
        />
      </Row>
      <details open={b.when || b.icon ? true : undefined}>
        <summary className="cursor-pointer text-sm">{s.t("builder.buttonMore")}</summary>
        <div className="mt-2 space-y-3">
          {vars.length ? (
            <div className="space-y-2">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={!!b.when}
                  onChange={(e) =>
                    onChange(setButtonWhen(spec, id, index, e.target.checked ? {} : null))
                  }
                />
                {s.t("builder.buttonWhen")}
              </label>
              {b.when ? (
                <>
                  <ConditionFields
                    s={s}
                    spec={spec}
                    vars={vars}
                    now={b.when}
                    onChange={(next) => onChange(setButtonWhen(spec, id, index, next))}
                  />
                  <p className="text-xs text-muted">{s.t("builder.buttonWhenHint")}</p>
                </>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-muted">{s.t("builder.buttonNoAnswers")}</p>
          )}
          <label className="block">
            <span className="label">{s.t("builder.buttonIcon")}</span>
            <input
              key={b.icon}
              className="input"
              inputMode="numeric"
              maxLength={30}
              defaultValue={b.icon ?? ""}
              onBlur={(e) =>
                e.target.value.trim() === (b.icon ?? "")
                  ? undefined
                  : onChange(
                      setButtonIcon(spec, id, index, e.target.value),
                      s.t("builder.buttonIconHint"),
                    )
              }
            />
            <span className="mt-1 block text-xs text-muted">{s.t("builder.buttonIconHint")}</span>
          </label>
        </div>
      </details>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-ghost text-xs"
          disabled={(moveCount(spec, id) ?? 0) >= MAX_BUTTONS}
          onClick={() => {
            const next = duplicateButton(spec, id, index);
            onChange(next?.spec ?? null);
            if (next) onSelect(next.index);
          }}
        >
          {s.t("builder.duplicate")}
        </button>
        <button
          type="button"
          className="btn-ghost text-xs text-danger"
          onClick={() => {
            onChange(removeButton(spec, id, index));
            onSelect(null);
          }}
        >
          {s.t("builder.removeButton")}
        </button>
      </div>
    </div>
  );
}

const moveCount = (spec: BotSpec, id: string) => {
  const step = spec.steps[id];
  return step?.type === "message" ? step.buttons?.length : undefined;
};

/** Новая кнопка: сначала подпись и действие, остальное правится у готовой. */
function NewButton({
  s,
  spec,
  id,
  onChange,
  onAdd,
  onSelect,
}: Omit<EditorProps, "lang"> & {
  onAdd: (place: Place) => void;
  onSelect: (i: number) => void;
}) {
  const [text, setText] = useState("");
  const [to, setTo] = useState<{ kind: "go"; to: string } | { kind: Plain } | null>(null);
  const [url, setUrl] = useState("");
  const site = to?.kind === "url" || to?.kind === "app";
  // «Назад», «В начало», «Поделиться» и «Скопировать» подписываем сами.
  const usual = to && (to.kind === "go" ? to.to === spec.start : !site);
  return (
    <details className="rounded-md border border-dashed border-line p-2">
      <summary className="cursor-pointer text-sm">{s.t("builder.addButton")}</summary>
      <div className="mt-2 space-y-2">
        <StepSelect
          s={s}
          spec={spec}
          label={s.t("builder.buttonDoes")}
          value={!to ? null : to.kind === "go" ? to.to : act(to.kind)}
          optional
          actions
          onNew={() => onAdd({ after: id, slot: NEW_BUTTON })}
          onChange={(x) => setTo(x ? { kind: "go", to: x } : null)}
          onAction={(kind) => setTo({ kind })}
        />
        <input
          className="input"
          value={text}
          aria-label={s.t("builder.buttonText")}
          placeholder={s.t("builder.buttonText")}
          onChange={(e) => setText(e.target.value)}
        />
        {site ? (
          <input
            className="input"
            inputMode="url"
            autoCapitalize="none"
            value={url}
            aria-label={s.t("builder.buttonAddress")}
            placeholder="https://"
            onChange={(e) => setUrl(e.target.value)}
          />
        ) : null}
        <button
          type="button"
          className="btn-secondary text-xs"
          disabled={!to || (!text.trim() && !usual) || (site && !url.trim())}
          onClick={() => {
            if (!to) return;
            const words = text.trim() ? everyLang(spec, text.trim()) : null;
            const next = addButton(
              spec,
              id,
              words,
              (to.kind === "url" || to.kind === "app" ? { ...to, url } : to) as ButtonAction,
            );
            onChange(next?.spec ?? null, site ? s.t("builder.buttonUrlHint") : undefined);
            if (!next) return;
            onSelect(next.index);
            setText("");
            setTo(null);
            setUrl("");
          }}
        >
          {s.t("builder.add")}
        </button>
      </div>
    </details>
  );
}

/** Кнопки сообщения. */
export function ButtonsEditor({
  s,
  spec,
  id,
  step,
  lang,
  onChange,
  onAdd,
}: EditorProps & {
  step: Extract<Step, { type: "message" }>;
  onAdd: (place: Place) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const buttons = step.buttons ?? [];
  const b = picked === null ? undefined : buttons[picked];
  const main = spec.bot.defaultLanguage;
  return (
    <div className="space-y-2">
      <span className="label">{s.t("builder.buttons")}</span>
      {buttons.length ? (
        <>
          <Keyboard
            rows={buttonRows(buttons, step.columns).map((row) =>
              row.map((x) => {
                const mark = MARK[actionOf(x)];
                const text = x.text[lang] || pickText(x.text, s.locale, main);
                return {
                  text: mark ? `${text} ${mark}` : text,
                  ...(x.style ? { look: LOOK[x.style] } : {}),
                  faint: !!x.when,
                };
              }),
            )}
            selected={b ? picked : null}
            onSelect={setPicked}
            onDrop={(from, to) => {
              const next = moveButton(spec, id, from, to);
              if (!next) return;
              onChange(next.spec);
              setPicked(next.index);
            }}
          />
          {b ? null : <p className="text-xs text-muted">{s.t("builder.buttonPick")}</p>}
        </>
      ) : null}
      {b && picked !== null ? (
        <ButtonFields
          key={picked}
          s={s}
          spec={spec}
          id={id}
          lang={lang}
          b={b}
          index={picked}
          onChange={onChange}
          onAdd={onAdd}
          onSelect={setPicked}
        />
      ) : null}
      {buttons.length < MAX_BUTTONS ? (
        <NewButton
          s={s}
          spec={spec}
          id={id}
          onChange={onChange}
          onAdd={onAdd}
          onSelect={setPicked}
        />
      ) : null}
      {buttons.some((x) => x.go) ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={remembers(step) !== null}
            onChange={(e) => onChange(setRemember(spec, id, e.target.checked))}
          />
          <span>
            {s.t("builder.remember")}
            <span className="block text-xs text-muted">{s.t("builder.rememberHint")}</span>
          </span>
        </label>
      ) : null}
    </div>
  );
}

/** Постоянное меню под полем ввода. */
export function MenuEditor({
  s,
  spec,
  lang,
  setLang,
  onChange,
}: Omit<EditorProps, "id"> & { setLang: (l: Lang) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [go, setGo] = useState<string | null>(spec.start);
  const { menu } = spec;
  const main = spec.bot.defaultLanguage;
  const b = picked === null ? undefined : menu?.buttons[picked];
  const line = (part: "text" | "hint", value: LocalText | undefined, max: number) => (
    <label className="block">
      <span className="label">
        {s.t(part === "text" ? "builder.menuLine" : "builder.menuPlaceholder")}
      </span>
      <input
        className="input"
        maxLength={max}
        value={value?.[lang] ?? ""}
        onChange={(e) => onChange(setMenuText(spec, part, lang, e.target.value))}
      />
    </label>
  );
  return (
    <details className="rounded-lg border border-line px-3 py-2">
      <summary className="cursor-pointer text-sm">{s.t("builder.menu")}</summary>
      <div className="mt-2 max-w-xl space-y-3 pb-1">
        <p className="text-xs text-muted">{s.t("builder.menuHint")}</p>
        {menu ? (
          <>
            <LangTabs spec={spec} lang={lang} setLang={setLang} />
            <Keyboard
              rows={buttonRows(menu.buttons).map((row) =>
                row.map((x) => ({ text: x.text[lang] || pickText(x.text, s.locale, main) })),
              )}
              selected={b ? picked : null}
              onSelect={setPicked}
              onDrop={(from, to) => {
                const next = moveMenuButton(spec, from, to);
                if (!next) return;
                onChange(next.spec);
                setPicked(next.index);
              }}
            />
          </>
        ) : null}
        {b && picked !== null ? (
          <div className="space-y-3 rounded-md border border-line p-3">
            <input
              className="input"
              aria-label={s.t("builder.buttonText")}
              value={b.text[lang] ?? ""}
              placeholder={pickText(b.text, s.locale, main)}
              onChange={(e) =>
                onChange(setMenuButton(spec, picked, { lang, value: e.target.value }))
              }
            />
            <StepSelect
              s={s}
              spec={spec}
              label={s.t("builder.menuGoes")}
              value={b.go}
              optional={false}
              onChange={(to) =>
                to ? onChange(setMenuButton(spec, picked, { go: to })) : undefined
              }
            />
            <Row>
              <Arrows
                s={s}
                can={(side) => moveMenuButton(spec, picked, side) !== null}
                onMove={(side) => {
                  const next = moveMenuButton(spec, picked, side);
                  if (!next) return;
                  onChange(next.spec);
                  setPicked(next.index);
                }}
              />
              <button
                type="button"
                className="btn-ghost text-xs text-danger"
                onClick={() => {
                  onChange(removeMenuButton(spec, picked));
                  setPicked(null);
                }}
              >
                {s.t("builder.removeButton")}
              </button>
            </Row>
          </div>
        ) : null}
        {(menu?.buttons.length ?? 0) < MAX_BUTTONS ? (
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <input
              className="input"
              value={text}
              aria-label={s.t("builder.buttonText")}
              placeholder={s.t("builder.buttonText")}
              onChange={(e) => setText(e.target.value)}
            />
            <StepSelect
              s={s}
              spec={spec}
              label={s.t("builder.menuGoes")}
              value={go !== null && spec.steps[go] ? go : null}
              optional={false}
              onChange={setGo}
            />
            <button
              type="button"
              className="btn-secondary"
              disabled={!text.trim() || go === null || !spec.steps[go]}
              onClick={() => {
                const next = addMenuButton(spec, everyLang(spec, text.trim()), go!);
                onChange(next, s.t("builder.menuTwin"));
                if (next) setText("");
              }}
            >
              {s.t("builder.addButton")}
            </button>
          </div>
        ) : null}
        {menu ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {line("text", menu.text, 200)}
            {line("hint", menu.hint, 64)}
          </div>
        ) : null}
      </div>
    </details>
  );
}
