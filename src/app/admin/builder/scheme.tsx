import { useState } from "react";
import {
  insertStep,
  moveDown,
  moveUp,
  NEW_STEP_KINDS,
  removeStep,
  setLink,
  stepLinks,
  stepOrder,
  type NewStepKind,
} from "@/core/builder/build/edit";
import {
  addButton,
  everyLang,
  MAX_BUTTONS,
  removeButton,
  setButtonText,
  setChoiceText,
  setText,
} from "@/core/builder/build/screen";
import type { BotSpec, Lang, Step } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Card } from "@/app/ui";
import { pickText, stepKind, stepTitle } from "./labels";
import type { Screen } from "./shared";

const BLANK = /‹[^›]*›/;

/** Шаги так, как идёт клиент: от начала вглубь, недостижимые в конце. */
export function StepList({
  s,
  spec,
  selected,
  onSelect,
  blankSteps,
}: {
  s: Screen;
  spec: BotSpec;
  selected: string | null;
  onSelect: (id: string) => void;
  blankSteps: string[];
}) {
  const order = stepOrder(spec);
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
                onClick={() => onSelect(id)}
                className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm ${on ? "bg-accent/10 ring-1 ring-accent/40" : "hover:bg-surface-2"}`}
                style={{ paddingLeft: `${0.5 + Math.min(depth ?? 0, 6) * 0.75}rem` }}
              >
                <span className="mt-0.5 shrink-0 text-[10px] uppercase tracking-wide text-muted">
                  {stepKind(s.t, step)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {stepTitle(s.t, spec, id, s.locale)}
                </span>
                {id === spec.start && <Badge tone="accent">{s.t("builder.startMark")}</Badge>}
                {blankSteps.includes(id) && <Badge tone="warn">{s.t("builder.blank")}</Badge>}
                {depth === null && <Badge tone="danger">{s.t("builder.lostMark")}</Badge>}
              </button>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/** Подпись выхода шага: «дальше», «если да», «кнопка «Записаться»». */
export function slotLabel(s: Screen, spec: BotSpec, step: Step, slot: string): string {
  if (slot.startsWith("button:") && step.type === "message") {
    const b = step.buttons?.[Number(slot.slice(7))];
    return s.t("builder.slot.button", {
      text: pickText(b?.text, s.locale, spec.bot.defaultLanguage),
    });
  }
  return s.t(`builder.slot.${slot}` as AdminKey);
}

function StepSelect({
  s,
  spec,
  value,
  optional,
  onChange,
  exclude,
}: {
  s: Screen;
  spec: BotSpec;
  value: string | null;
  optional: boolean;
  onChange: (to: string | null) => void;
  exclude?: string;
}) {
  return (
    <select
      className="input"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
    >
      {(optional || value === null) && <option value="">{s.t("builder.nowhere")}</option>}
      {stepOrder(spec)
        .filter((o) => o.id !== exclude)
        .map(({ id }) => (
          <option key={id} value={id}>
            {stepKind(s.t, spec.steps[id]!)}: {stepTitle(s.t, spec, id, s.locale)}
          </option>
        ))}
    </select>
  );
}

/** Что можно поменять в шаге руками. Остальное — словами через ИИ (ниже на странице). */
export function StepPanel({
  s,
  spec,
  id,
  lang,
  setLang,
  onChange,
  onSelect,
}: {
  s: Screen;
  spec: BotSpec;
  id: string | null;
  lang: Lang;
  setLang: (l: Lang) => void;
  onChange: (next: BotSpec | null) => void;
  onSelect: (id: string | null) => void;
}) {
  const [newKind, setNewKind] = useState<NewStepKind>("message");
  const [newText, setNewText] = useState("");
  const [newSlot, setNewSlot] = useState("next");
  const [btnText, setBtnText] = useState("");
  const [btnGo, setBtnGo] = useState("");
  const step = id ? spec.steps[id] : undefined;
  if (!id || !step)
    return (
      <Card>
        <p className="text-sm text-muted">{s.t("builder.pickStep")}</p>
      </Card>
    );
  const main = spec.bot.defaultLanguage;
  const links = stepLinks(step);
  const plain = links.filter((l) => !l.slot.startsWith("button:"));
  const text = "text" in step && step.text ? (step.text[lang] ?? "") : null;
  const simple = ["message", "ask", "poll", "notify_owner", "handoff", "end"].includes(step.type);
  const insertSlots = links.length ? links : [];
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          {stepKind(s.t, step)}
          <code className="text-xs text-muted">{id}</code>
        </span>
      }
      actions={
        <div className="flex gap-1">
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
      }
    >
      <div className="space-y-4">
        {spec.bot.languages.length > 1 && (
          <div className="flex gap-1">
            {spec.bot.languages.map((l) => (
              <button
                key={l}
                type="button"
                className={`rounded-full border px-2.5 py-0.5 text-xs ${l === lang ? "border-accent bg-accent/10" : "border-line"}`}
                onClick={() => setLang(l)}
              >
                {l}
              </button>
            ))}
          </div>
        )}
        {!simple && <p className="text-sm text-muted">{s.t("builder.advanced")}</p>}
        {text !== null && (
          <label className="block">
            <span className="label">{s.t("builder.text")}</span>
            <textarea
              className={`input min-h-24 ${BLANK.test(text) ? "ring-1 ring-warn" : ""}`}
              value={text}
              placeholder={pickText("text" in step ? step.text : null, s.locale, main)}
              onChange={(e) => onChange(setText(spec, id, lang, e.target.value))}
            />
            {BLANK.test(text) && (
              <span className="mt-1 block text-xs text-warn">{s.t("builder.blankHint")}</span>
            )}
          </label>
        )}
        {step.type === "message" && (
          <div>
            <span className="label">{s.t("builder.buttons")}</span>
            <div className="space-y-2">
              {(step.buttons ?? []).map((b, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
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
                      value={b.go}
                      optional={false}
                      onChange={(to) =>
                        to &&
                        onChange({
                          ...spec,
                          steps: { ...spec.steps, [id]: setLink(step, `button:${i}`, to) },
                        })
                      }
                    />
                  ) : (
                    <span className="truncate self-center text-xs text-muted">{b.url}</span>
                  )}
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    aria-label={s.t("builder.removeButton")}
                    onClick={() => onChange(removeButton(spec, id, i))}
                  >
                    ✕
                  </button>
                </div>
              ))}
              {(step.buttons?.length ?? 0) < MAX_BUTTONS && (
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <input
                    className="input"
                    value={btnText}
                    placeholder={s.t("builder.buttonText")}
                    onChange={(e) => setBtnText(e.target.value)}
                  />
                  <StepSelect
                    s={s}
                    spec={spec}
                    value={btnGo || null}
                    optional
                    onChange={(to) => setBtnGo(to ?? "")}
                  />
                  <button
                    type="button"
                    className="btn-secondary text-xs"
                    disabled={!btnText.trim() || !btnGo}
                    onClick={() => {
                      onChange(addButton(spec, id, everyLang(spec, btnText.trim()), btnGo));
                      setBtnText("");
                      setBtnGo("");
                    }}
                  >
                    {s.t("builder.addButton")}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        {(step.type === "ask" && step.choices?.length) || step.type === "poll" ? (
          <div>
            <span className="label">{s.t("builder.choices")}</span>
            <div className="space-y-2">
              {(step.type === "poll" ? step.options : (step.choices ?? [])).map((c, i) => (
                <input
                  key={i}
                  className="input"
                  value={c.text[lang] ?? ""}
                  placeholder={pickText(c.text, s.locale, main)}
                  onChange={(e) => onChange(setChoiceText(spec, id, i, lang, e.target.value))}
                />
              ))}
            </div>
          </div>
        ) : null}
        {plain.length > 0 && (
          <div>
            <span className="label">{s.t("builder.links")}</span>
            <div className="space-y-2">
              {plain.map((l) => (
                <div key={l.slot} className="grid items-center gap-2 sm:grid-cols-[8rem_1fr]">
                  <span className="text-xs text-muted">{slotLabel(s, spec, step, l.slot)}</span>
                  <StepSelect
                    s={s}
                    spec={spec}
                    value={l.to}
                    optional={l.optional}
                    onChange={(to) =>
                      onChange({
                        ...spec,
                        steps: { ...spec.steps, [id]: setLink(step, l.slot, to) },
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        )}
        {insertSlots.length > 0 && (
          <div className="rounded-lg border border-dashed border-line p-3">
            <span className="label">{s.t("builder.insert")}</span>
            <div className="grid gap-2 sm:grid-cols-2">
              {insertSlots.length > 1 && (
                <select
                  className="input"
                  value={newSlot}
                  onChange={(e) => setNewSlot(e.target.value)}
                >
                  {insertSlots.map((l) => (
                    <option key={l.slot} value={l.slot}>
                      {slotLabel(s, spec, step, l.slot)}
                    </option>
                  ))}
                </select>
              )}
              <select
                className="input"
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as NewStepKind)}
              >
                {NEW_STEP_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {s.t(`builder.kind.${k}` as AdminKey)}
                  </option>
                ))}
              </select>
              <input
                className="input sm:col-span-2"
                value={newText}
                placeholder={s.t("builder.insertText")}
                onChange={(e) => setNewText(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn-secondary mt-2 text-xs"
              disabled={!newText.trim()}
              onClick={() => {
                const slot = insertSlots.some((l) => l.slot === newSlot)
                  ? newSlot
                  : insertSlots[0]!.slot;
                const r = insertStep(spec, id, slot, newKind, everyLang(spec, newText.trim()));
                onChange(r?.spec ?? null);
                if (r) {
                  setNewText("");
                  onSelect(r.id);
                }
              }}
            >
              {s.t("builder.add")}
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}
