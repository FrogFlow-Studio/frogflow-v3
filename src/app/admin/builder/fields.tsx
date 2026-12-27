import { AiLocked } from "./start";
import { useRef } from "react";
import {
  addChoice,
  canUseBooking,
  conditionOps,
  conditionVars,
  nameOf,
  MAX_CHOICES,
  newQuestion,
  readQuiz,
  readWhen,
  removeChoice,
  setCondition,
  setQuiz,
  setSetting,
  setWhen,
  stepSettings,
  UNITS,
  type ConditionChange,
  type ConditionChoice,
  type ConditionOp,
  type Quiz,
  type Setting,
  type SettingValue,
  type Unit,
} from "@/core/builder/build/settings";
import { everyLang, setChoiceText } from "@/core/builder/build/screen";
import type { VarInfo } from "@/core/builder/build/vars";
import { formSteps } from "@/core/builder/spec/answers";
import type { BotSpec, Condition as ConditionRule, Lang, LocalText } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { columnTitle, pickText, tableTitle, varTitle, wayTitle } from "./labels";
import { CellsField } from "./cells";
import { PairsField } from "./pairs";
import { CardsField, MediaField, PlaceField } from "./media";
import type { Screen } from "./shared";
import { ToneTools } from "./ai";
import { TextTools } from "./text-tools";
import { WaysField } from "./ways";

const BLANK = /‹[^›]*›/;

interface Edit {
  s: Screen;
  spec: BotSpec;
  id: string;
  lang: Lang;
  onChange: (next: BotSpec | null, problem?: string) => void;
}

/** На каком языке бота правим тексты. */
export function LangTabs({
  spec,
  lang,
  setLang,
  blank,
}: {
  spec: BotSpec;
  lang: Lang;
  setLang: (l: Lang) => void;
  /** Языки, на которых в шаге осталось незаполненное место. */
  blank?: ReadonlySet<Lang>;
}) {
  if (spec.bot.languages.length < 2) return null;
  return (
    <div className="flex gap-1">
      {spec.bot.languages.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={l === lang}
          className={`rounded-full border px-2.5 py-0.5 text-xs ${l === lang ? "border-accent bg-accent/10" : "border-line"} ${blank?.has(l) ? "ring-1 ring-warn" : ""}`}
          onClick={() => setLang(l)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/** Строка или абзац, куда можно вставить ответ клиента: кнопка ставит его на место курсора. */
export function VarText({
  s,
  spec,
  label,
  value,
  placeholder,
  vars,
  long,
  hint,
  rich,
  size,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  label: string;
  value: string;
  placeholder?: string;
  vars: VarInfo[];
  long?: boolean;
  hint?: string;
  /** Можно оформлять слова: жирный, курсив, цитата, ссылка. */
  rich?: boolean;
  /** Сколько знаков уже занято и сколько берёт Telegram. */
  size?: { used: number; max: number; caption?: boolean };
  onChange: (value: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const blank = BLANK.test(value);
  const insert = (ref: string) => {
    const el = field.current;
    const from = el?.selectionStart ?? value.length;
    const to = el?.selectionEnd ?? from;
    const put = `{${ref}}`;
    onChange(value.slice(0, from) + put + value.slice(to));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(from + put.length, from + put.length);
    });
  };
  const common = {
    ref: field,
    value,
    placeholder,
    "aria-label": label,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  return (
    <div>
      <span className="label">{label}</span>
      {rich ? <TextTools s={s} field={field} value={value} onChange={onChange} /> : null}
      {long ? (
        <textarea className={`input min-h-24 ${blank ? "ring-1 ring-warn" : ""}`} {...common} />
      ) : (
        <input className={`input ${blank ? "ring-1 ring-warn" : ""}`} {...common} />
      )}
      {rich ? <ToneTools s={s} value={value} onChange={onChange} /> : null}
      {blank ? (
        <span className="mt-1 block text-xs text-warn">{s.t("builder.blankHint")}</span>
      ) : null}
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
      {size ? <TextSize s={s} {...size} /> : null}
      {vars.length ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-muted">{s.t("builder.vars")}</summary>
          <div className="mt-1 flex flex-wrap gap-1">
            {vars.map((v) => (
              <button
                key={v.ref}
                type="button"
                title={`{${v.ref}}`}
                className="max-w-full truncate rounded-full border border-line px-2 py-0.5 text-xs hover:border-accent"
                onClick={() => insert(v.ref)}
              >
                {varTitle(s.t, spec, v, s.locale)}
              </button>
            ))}
          </div>
          <span className="mt-1 block text-xs text-muted">{s.t("builder.spare")}</span>
        </details>
      ) : null}
    </div>
  );
}

function TextSize({
  s,
  used,
  max,
  caption,
}: {
  s: Screen;
  used: number;
  max: number;
  caption?: boolean;
}) {
  // Пока до предела далеко, счётчик только мешает.
  if (used < max * 0.7) return null;
  const over = used > max;
  return (
    <span className={`mt-1 block text-xs ${over && !caption ? "text-danger" : "text-muted"}`}>
      {s.t("builder.textLeft", { n: used, max })}
      {over ? ` ${s.t(caption ? "builder.captionLong" : "builder.textTooLong")}` : ""}
    </span>
  );
}

function optionTitle(s: Screen, spec: BotSpec, id: string, set: Setting, value: string): string {
  if (set.kind !== "select") return value;
  const main = spec.bot.defaultLanguage;
  switch (set.of) {
    case "input":
      return s.t(`builder.kind.${value === "text" ? "ask" : value}` as AdminKey);
    case "table":
      return tableTitle(s.t, value, spec.tables[value]?.label ?? null, s.locale);
    case "column":
      if (!value) return s.t(`builder.none.${NONE.has(set.key) ? set.key : "photo"}` as AdminKey);
      return columnTitle(
        s.t,
        value,
        spec.tables[set.table ?? ""]?.fields[value]?.label ?? null,
        s.locale,
      );
    case "option": {
      const step = spec.steps[id];
      const option = step?.type === "poll" && value ? step.options[Number(value)] : null;
      return option ? pickText(option.text, s.locale, main) : s.t("builder.noCorrect");
    }
    case "var": {
      if (!value) return s.t("builder.noPhoto");
      const from = Object.values(spec.steps).find((x) => "saveAs" in x && x.saveAs === value);
      return from && "text" in from ? pickText(from.text, s.locale, main) : value;
    }
    case "row": {
      if (!value) return s.t("builder.noMaster");
      const from = Object.values(spec.steps).find(
        (x) =>
          (x.type === "pick" && x.saveAs === value) ||
          (x.type === "block" && x.params?.saveAs === value),
      );
      const table =
        from?.type === "pick" ? from.from : from?.type === "block" ? from.params?.table : "";
      return tableTitle(s.t, String(table), spec.tables[String(table)]?.label ?? null, s.locale);
    }
    case "scale":
      return value === "5" ? "⭐ 1–5" : "1–10";
    case "way":
      return value ? wayTitle(s.t, value) : s.t("builder.way.any");
    case "currency":
      return value;
  }
}

const DAYS = [1, 2, 3, 4, 5, 6, 7];
/** Как назвать «столбца нет» у каждой настройки. */
const NONE = new Set(["by", "stock", "daysOffField"]);
/** Подсказка, как это писать. */
const HINTED = new Set(["like", "breaks", "daysOff", "tips", "returns", "link"]);

function SettingField({ s, spec, id, lang, onChange, set }: Edit & { set: Setting }) {
  const label = set.label
    ? pickText(set.label, s.locale, spec.bot.defaultLanguage)
    : s.t(`builder.set.${set.key}` as AdminKey);
  const put = (value: SettingValue) => onChange(setSetting(spec, id, set.key, value));
  switch (set.kind) {
    case "bool":
      return (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={set.value}
            onChange={(e) => put(e.target.checked)}
          />
          {label}
        </label>
      );
    case "number":
      return (
        <label className="block">
          <span className="label">{label}</span>
          <input
            type="number"
            className="input"
            min={set.min}
            max={set.max}
            value={set.value ?? ""}
            placeholder={
              set.fallback !== undefined
                ? String(set.fallback)
                : s.t(
                    EXTRA.has(set.key) || OFF.has(set.key) || CHECK.test(set.key)
                      ? "builder.notSet"
                      : "builder.unlimited",
                  )
            }
            onChange={(e) => {
              if (e.target.value === "") return put(null);
              const n = Number(e.target.value);
              // Пока число набирают, оно может быть ещё мало: ждём допустимое, не ругаясь.
              if (Number.isInteger(n) && n >= set.min && n <= set.max) put(n);
            }}
          />
        </label>
      );
    case "time":
      return (
        <label className="block">
          <span className="label">{label}</span>
          <input
            type="time"
            className="input"
            value={set.value.padStart(5, "0")}
            onChange={(e) => (e.target.value ? put(e.target.value) : undefined)}
          />
        </label>
      );
    case "days":
      return (
        <fieldset>
          <legend className="label">{label}</legend>
          <div className="flex flex-wrap gap-1">
            {DAYS.map((d) => {
              const on = set.value.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  className={`rounded-md border px-2.5 py-1 text-xs ${on ? "border-accent bg-accent/10 font-medium" : "border-line text-muted"}`}
                  onClick={() => put(on ? set.value.filter((x) => x !== d) : [...set.value, d])}
                >
                  {s.t(`builder.day.${d}` as AdminKey)}
                </button>
              );
            })}
          </div>
        </fieldset>
      );
    case "select":
      return (
        <label className="block">
          <span className="label">{label}</span>
          <select className="input" value={set.value} onChange={(e) => put(e.target.value)}>
            {set.options.includes(set.value) ? null : <option value={set.value}>…</option>}
            {set.options.map((v) => (
              <option key={v} value={v}>
                {optionTitle(s, spec, id, set, v)}
              </option>
            ))}
          </select>
        </label>
      );
    case "cells":
      return <CellsField s={s} spec={spec} id={id} onChange={onChange} set={set} />;
    case "columns": {
      const fields = Object.entries(spec.tables[set.table]?.fields ?? {});
      return (
        <fieldset>
          <legend className="label">{label}</legend>
          <div className="space-y-1">
            {fields.map(([k, f]) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={set.value.includes(k)}
                  onChange={(e) =>
                    put(e.target.checked ? [...set.value, k] : set.value.filter((x) => x !== k))
                  }
                />
                {columnTitle(s.t, k, f.label, s.locale)}
              </label>
            ))}
          </div>
        </fieldset>
      );
    }
    case "amount": {
      const fixed = typeof set.value === "number";
      return (
        <div>
          <span className="label">{label}</span>
          <div className="space-y-2">
            {set.vars.length ? (
              <select
                className="input"
                aria-label={label}
                value={fixed ? "" : set.value}
                onChange={(e) => put(e.target.value || 1000)}
              >
                <option value="">{s.t("builder.fixedAmount")}</option>
                {set.vars.map((v) => (
                  <option key={v.ref} value={`{${v.ref}}`}>
                    {varTitle(s.t, spec, v, s.locale)}
                  </option>
                ))}
              </select>
            ) : null}
            {fixed ? (
              <input
                type="number"
                className="input"
                aria-label={s.t("builder.fixedAmount")}
                min={1}
                value={set.value}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (n > 0) put(n);
                }}
              />
            ) : null}
          </div>
        </div>
      );
    }
    case "line":
      return (
        <VarText
          s={s}
          spec={spec}
          label={label}
          value={set.value}
          vars={set.vars}
          onChange={put}
          hint={set.key === "channel" ? s.t("builder.channelHint") : undefined}
        />
      );
    case "text":
      return (
        <VarText
          s={s}
          spec={spec}
          label={label}
          long={set.key === "text" || set.key === "to"}
          value={set.value[lang] ?? ""}
          placeholder={set.usual ? s.t("builder.usualText") : undefined}
          vars={set.vars}
          onChange={(v) =>
            // Своё вместо обычного: на остальных языках сразу тот же текст, а не пустота.
            put(
              Object.values(set.value).some((x) => x?.trim())
                ? { ...set.value, [lang]: v }
                : everyLang(spec, v),
            )
          }
        />
      );
    case "media":
      return <MediaField s={s} spec={spec} id={id} lang={lang} onChange={onChange} />;
    case "cards":
      return <CardsField s={s} spec={spec} id={id} lang={lang} onChange={onChange} />;
    case "ways":
      return <WaysField s={s} spec={spec} lang={lang} value={set.value} onChange={put} />;
    case "pairs":
      return <PairsField s={s} spec={spec} id={id} onChange={onChange} set={set} />;
    case "place":
      return <PlaceField s={s} spec={spec} id={id} onChange={onChange} value={set.value} />;
    case "plain":
      return (
        <label className="block">
          <span className="label">{label}</span>
          <input
            key={set.value}
            className="input"
            inputMode={set.mode}
            defaultValue={set.value}
            onBlur={(e) =>
              e.target.value.trim() === set.value
                ? undefined
                : onChange(
                    setSetting(spec, id, set.key, e.target.value),
                    HINTED.has(set.key) ? s.t(`builder.${set.key}Hint` as AdminKey) : undefined,
                  )
            }
          />
          {HINTED.has(set.key) ? (
            <span className="mt-1 block text-xs text-muted">
              {s.t(`builder.${set.key}Hint` as AdminKey)}
            </span>
          ) : null}
        </label>
      );
    case "long":
      return (
        <label className="block">
          <span className="label">{label}</span>
          <textarea
            key={set.value}
            className="input"
            rows={8}
            maxLength={set.max}
            placeholder={set.value.startsWith("‹") ? set.value.slice(1, -1) : undefined}
            defaultValue={set.value.startsWith("‹") ? "" : set.value}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v !== set.value && (v || !set.value.startsWith("‹"))) put(v);
            }}
          />
          <span className="mt-1 block text-xs text-muted">
            {s.t(`builder.${set.key}Hint` as AdminKey)}
          </span>
          <AiLocked ai={s.ai} s={s} />
        </label>
      );
    case "tables":
      return (
        <fieldset>
          <legend className="label">{label}</legend>
          <div className="space-y-1">
            {set.options.map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={set.value.includes(k)}
                  onChange={(e) =>
                    put(e.target.checked ? [...set.value, k] : set.value.filter((x) => x !== k))
                  }
                />
                {tableTitle(s.t, k, spec.tables[k]?.label ?? null, s.locale)}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">{s.t("builder.tablesHint")}</p>
        </fieldset>
      );
    case "url":
      return (
        <label className="block">
          <span className="label">{label}</span>
          <input
            key={set.value}
            className="input"
            inputMode="url"
            placeholder="https://"
            defaultValue={set.value.startsWith("‹") ? "" : set.value}
            onBlur={(e) =>
              [set.value, ""].includes(e.target.value.trim())
                ? undefined
                : onChange(
                    setSetting(spec, id, set.key, e.target.value),
                    s.t("builder.buttonUrlHint"),
                  )
            }
          />
        </label>
      );
  }
}

/** Редкие настройки сообщения. */
const EXTRA = new Set(["replace", "typing", "pin", "deleteAfter"]);
/** Не задано — значит, этого нет: предела тут не бывает. */
const OFF = new Set(["remindAfter", "cancelAfter", "discountPercent", "discountFrom", "prepay"]);
/** Проверка ответа: нужна не каждому вопросу. */
const CHECK = /^(min|max)[A-Z]|^(like|error|known)$/;

/** Всё, что настраивается у этого шага. */
export function StepSettings(p: Edit) {
  const { s } = p;
  const list = stepSettings(p.spec, p.id);
  const step = p.spec.steps[p.id];
  if (!list.length && step?.type !== "schedule") return null;
  // Редкое спрятано: рядом с текстом остаётся то, что меняют чаще.
  const extra = list.filter((set) =>
    step?.type === "message" ? EXTRA.has(set.key) : step?.type === "ask" && CHECK.test(set.key),
  );
  const used = (set: Setting) =>
    set.kind === "text"
      ? Object.values(set.value).some((x) => x?.trim())
      : "value" in set && set.value !== null && set.value !== false && set.value !== "";
  return (
    <div className="space-y-3">
      <When {...p} />
      {step?.type === "form" ? <FormQuestions {...p} /> : null}
      {list
        .filter((set) => !extra.includes(set))
        .map((set) => (
          <SettingField key={set.key} {...p} set={set} />
        ))}
      {extra.length ? (
        <details key={p.id} open={extra.some(used)}>
          <summary className="cursor-pointer text-sm">
            {s.t(step?.type === "ask" ? "builder.answerCheck" : "builder.extra")}
          </summary>
          <div className="mt-2 space-y-3">
            {extra.map((set) => (
              <SettingField key={set.key} {...p} set={set} />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

/** Только эти настройки шага: первые вопросы владельцу, без остальных. */
export function SomeSettings({ keys, ...p }: Edit & { keys: readonly string[] }) {
  return (
    <div className="space-y-3">
      {stepSettings(p.spec, p.id)
        .filter((set) => keys.includes(set.key))
        .map((set) => (
          <SettingField key={set.key} {...p} set={set} />
        ))}
    </div>
  );
}

/** Какие вопросы попадут на страницу анкеты: остальные бот задаст в чате. */
function FormQuestions({ s, spec, id }: Edit) {
  const list = formSteps(spec, id);
  return (
    <div className="text-sm">
      <span className="label">{s.t("builder.formOnPage")}</span>
      {list.length ? (
        <ol className="list-decimal space-y-0.5 pl-5">
          {list.map((q) => (
            <li key={q.id}>{pickText(q.step.text, s.locale, spec.bot.defaultLanguage)}</li>
          ))}
        </ol>
      ) : null}
      <span className="mt-1 block text-xs text-muted">{s.t("builder.formOnPageHint")}</span>
    </div>
  );
}

function When({ s, spec, id, onChange }: Edit) {
  const step = spec.steps[id];
  const when = readWhen(step);
  // Повтор от «сейчас» начинается с ближайшего часа: срок ему не нужен.
  if (!when || (step?.type === "schedule" && step.repeat && when.base === "now")) return null;
  const booking = when.base === "booking" || canUseBooking(spec, id);
  const base = when.base === "now" ? "now" : when.before ? "before" : "after";
  return (
    <div>
      <span className="label">{s.t("builder.when")}</span>
      <div className="grid grid-cols-2 gap-2">
        <input
          type="number"
          className="input"
          min={0}
          aria-label={s.t("builder.when")}
          value={when.amount}
          onChange={(e) => {
            const amount = Number(e.target.value);
            if (e.target.value !== "" && Number.isInteger(amount) && amount > 0)
              onChange(setWhen(spec, id, { amount }));
          }}
        />
        <select
          className="input"
          aria-label={s.t("builder.unit")}
          value={when.unit}
          onChange={(e) => onChange(setWhen(spec, id, { unit: e.target.value as Unit }))}
        >
          {Object.keys(UNITS).map((u) => (
            <option key={u} value={u}>
              {s.t(`builder.unit.${u}` as AdminKey)}
            </option>
          ))}
        </select>
        <select
          className="input col-span-2"
          aria-label={s.t("builder.base")}
          value={base}
          onChange={(e) =>
            onChange(
              setWhen(
                spec,
                id,
                e.target.value === "now"
                  ? { base: "now" }
                  : { base: "booking", before: e.target.value === "before" },
              ),
            )
          }
        >
          <option value="now">{s.t("builder.base.now")}</option>
          {booking ? (
            <>
              <option value="before">{s.t("builder.base.before")}</option>
              <option value="after">{s.t("builder.base.after")}</option>
            </>
          ) : null}
        </select>
      </div>
    </div>
  );
}

/** Варианты ответа: подпись, убрать, добавить. */
export function Choices({
  s,
  spec,
  id,
  lang,
  onChange,
  list,
}: Edit & { list: Array<{ value: string; text: LocalText }> }) {
  return (
    <div>
      <span className="label">{s.t("builder.choices")}</span>
      <div className="space-y-2">
        {list.map((c, i) => (
          <div key={c.value} className="flex gap-2">
            <input
              className={`input ${BLANK.test(c.text[lang] ?? "") ? "ring-1 ring-warn" : ""}`}
              aria-label={s.t("builder.choice", { n: i + 1 })}
              value={c.text[lang] ?? ""}
              placeholder={pickText(c.text, s.locale, spec.bot.defaultLanguage)}
              onChange={(e) => onChange(setChoiceText(spec, id, i, lang, e.target.value))}
            />
            <button
              type="button"
              className="btn-ghost shrink-0 text-xs"
              aria-label={s.t("builder.removeChoice")}
              disabled={list.length <= 2}
              onClick={() => onChange(removeChoice(spec, id, i))}
            >
              ✕
            </button>
          </div>
        ))}
        {list.length < MAX_CHOICES ? (
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => onChange(addChoice(spec, id))}
          >
            {s.t("builder.addChoice")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Развилка словами: ответ, сравнение, значение. */
export function Condition({ s, spec, id, onChange }: Edit) {
  const step = spec.steps[id];
  if (step?.type !== "branch") return null;
  const vars = conditionVars(spec, id);
  if (!vars.length) return <p className="text-sm text-muted">{s.t("builder.noAnswers")}</p>;
  return (
    <div>
      <span className="label">{s.t("builder.condition")}</span>
      <ConditionFields
        s={s}
        spec={spec}
        vars={vars}
        now={step.if}
        onChange={(next) => onChange(setCondition(spec, id, next))}
      />
    </div>
  );
}

const CONDITION_GROUPS = ["answers", "tags", "calc", "time"] as const;

/** Ответ, сравнение, значение: одинаково у развилки и у кнопки с условием. */
export function ConditionFields({
  s,
  spec,
  vars,
  now,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  vars: ConditionChoice[];
  now: ConditionRule;
  onChange: (next: ConditionChange) => void;
}) {
  const about = vars.find((v) => v.name === nameOf(now));
  const needs = now.op !== "set" && now.op !== "unset" && about?.as !== "buyer";
  const value = String(now.value ?? "");
  const groups = CONDITION_GROUPS.map((g) => ({
    g,
    list: vars.filter((v) =>
      g === "time"
        ? v.as === "clock" || v.as === "day"
        : g === (v.as === "many" || v.as === "buyer" || !v.as ? "answers" : v.as),
    ),
  })).filter((x) => x.list.length);
  return (
    <div className="space-y-2">
      <select
        className="input"
        aria-label={s.t("builder.condition")}
        value={about?.name ?? ""}
        onChange={(e) => onChange({ var: e.target.value })}
      >
        {about ? null : <option value="">{s.t("builder.pickAnswer")}</option>}
        {groups.map(({ g, list }) => (
          <optgroup key={g} label={s.t(`builder.from.${g}` as AdminKey)}>
            {list.map((v) => (
              <option key={v.name} value={v.name}>
                {varTitle(s.t, spec, v.info, s.locale)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {about ? (
        <select
          className="input"
          aria-label={s.t("builder.op")}
          value={now.op}
          onChange={(e) => onChange({ op: e.target.value as ConditionOp })}
        >
          {conditionOps(about).map((op) => (
            <option key={op} value={op}>
              {s.t(
                `builder.op.${about.as && about.as !== "tags" && about.as !== "calc" ? `${about.as}.` : ""}${op}` as AdminKey,
              )}
            </option>
          ))}
        </select>
      ) : null}
      {about && needs && about.options ? (
        <select
          className="input"
          aria-label={s.t("builder.opValue")}
          value={value}
          onChange={(e) => onChange({ value: e.target.value })}
        >
          {about.options.map((o) => (
            <option key={o.value} value={o.value}>
              {pickText(o.text, s.locale, spec.bot.defaultLanguage)}
            </option>
          ))}
        </select>
      ) : null}
      {about && needs && about.as === "clock" ? (
        <input
          type="time"
          className="input"
          aria-label={s.t("builder.opValue")}
          value={`${value.padStart(4, "0").slice(0, 2)}:${value.padStart(4, "0").slice(2)}`}
          onChange={(e) =>
            e.target.value ? onChange({ value: e.target.value.replace(":", "") }) : undefined
          }
        />
      ) : null}
      {about && needs && about.as === "day" ? (
        <select
          className="input"
          aria-label={s.t("builder.opValue")}
          value={value}
          onChange={(e) => onChange({ value: e.target.value })}
        >
          {DAYS.map((d) => (
            <option key={d} value={d}>
              {s.t(`builder.day.${d}` as AdminKey)}
            </option>
          ))}
        </select>
      ) : null}
      {about && needs && !about.options && about.as !== "clock" && about.as !== "day" ? (
        <input
          className="input"
          type={about.info.kind === "number" ? "number" : "text"}
          aria-label={s.t("builder.opValue")}
          value={value}
          onChange={(e) =>
            e.target.value === "" && about.info.kind === "number"
              ? undefined
              : onChange({ value: e.target.value })
          }
        />
      ) : null}
    </div>
  );
}

const at = <T,>(xs: T[], i: number, fn: (x: T) => T): T[] =>
  xs.map((x, n) => (n === i ? fn(x) : x));

/** Вопросы викторины с баллами и итоги по сумме баллов. */
export function QuizEditor({ s, spec, id, lang, onChange }: Edit) {
  const quiz = readQuiz(spec.steps[id]);
  if (!quiz) return null;
  const put = (next: Quiz) => onChange(setQuiz(spec, id, next));
  const ask = (i: number, fn: (q: Quiz["questions"][number]) => Quiz["questions"][number]) =>
    put({ ...quiz, questions: at(quiz.questions, i, fn) });
  const say = (t: LocalText | undefined, v: string) => ({ ...t, [lang]: v });
  return (
    <div className="space-y-4">
      {quiz.questions.map((q, i) => (
        <fieldset key={i} className="space-y-2 border-t border-line pt-3">
          <legend className="sr-only">{s.t("builder.quizQuestion", { n: i + 1 })}</legend>
          <div className="flex items-end gap-2">
            <label className="block flex-1">
              <span className="label">{s.t("builder.quizQuestion", { n: i + 1 })}</span>
              <input
                className="input"
                value={q.text[lang] ?? ""}
                onChange={(e) => ask(i, (x) => ({ ...x, text: say(x.text, e.target.value) }))}
              />
            </label>
            {quiz.questions.length > 1 ? (
              <button
                type="button"
                className="btn-ghost text-xs"
                aria-label={s.t("builder.quizRemove")}
                onClick={() =>
                  put({ ...quiz, questions: quiz.questions.filter((_, n) => n !== i) })
                }
              >
                ✕
              </button>
            ) : null}
          </div>
          {q.options.map((o, j) => (
            <div key={j} className="grid grid-cols-[minmax(0,1fr)_4.5rem_auto] gap-2">
              <input
                className="input"
                aria-label={s.t("builder.choice", { n: j + 1 })}
                value={o.text[lang] ?? ""}
                onChange={(e) =>
                  ask(i, (x) => ({
                    ...x,
                    options: at(x.options, j, (y) => ({ ...y, text: say(y.text, e.target.value) })),
                  }))
                }
              />
              <input
                type="number"
                className="input"
                aria-label={s.t("builder.quizScore")}
                title={s.t("builder.quizScore")}
                value={o.score ?? 0}
                onChange={(e) =>
                  ask(i, (x) => ({
                    ...x,
                    options: at(x.options, j, (y) => ({ ...y, score: Number(e.target.value) })),
                  }))
                }
              />
              <button
                type="button"
                className="btn-ghost text-xs"
                aria-label={s.t("builder.removeChoice")}
                disabled={q.options.length <= 2}
                onClick={() =>
                  ask(i, (x) => ({ ...x, options: x.options.filter((_, n) => n !== j) }))
                }
              >
                ✕
              </button>
            </div>
          ))}
          {q.options.length < MAX_CHOICES ? (
            <button
              type="button"
              className="btn-ghost text-xs"
              onClick={() =>
                ask(i, (x) => ({
                  ...x,
                  options: [...x.options, { ...newQuestion(spec).options[1]!, score: 0 }],
                }))
              }
            >
              {s.t("builder.addChoice")}
            </button>
          ) : null}
        </fieldset>
      ))}
      <button
        type="button"
        className="btn-secondary text-xs"
        onClick={() => put({ ...quiz, questions: [...quiz.questions, newQuestion(spec)] })}
      >
        {s.t("builder.quizAdd")}
      </button>
      <div>
        <span className="label">{s.t("builder.quizResults")}</span>
        <p className="mb-2 text-xs text-muted">{s.t("builder.quizResultsHint")}</p>
        <div className="space-y-2">
          {quiz.results.map((r, i) => (
            <div key={r.key} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] gap-2">
              <input
                type="number"
                className="input"
                aria-label={s.t("builder.quizMin")}
                key={r.min}
                defaultValue={r.min}
                onBlur={(e) =>
                  Number(e.target.value) === r.min
                    ? undefined
                    : put({
                        ...quiz,
                        results: at(quiz.results, i, (x) => ({
                          ...x,
                          min: Number(e.target.value),
                        })),
                      })
                }
              />
              <input
                className="input"
                aria-label={s.t("builder.quizResult", { n: i + 1 })}
                value={r.text?.[lang] ?? ""}
                onChange={(e) =>
                  put({
                    ...quiz,
                    results: at(quiz.results, i, (x) => ({
                      ...x,
                      text: say(x.text, e.target.value),
                    })),
                  })
                }
              />
              <button
                type="button"
                className="btn-ghost text-xs"
                aria-label={s.t("builder.quizRemoveResult")}
                disabled={quiz.results.length < 2}
                onClick={() => put({ ...quiz, results: quiz.results.filter((_, n) => n !== i) })}
              >
                ✕
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => {
              const taken = new Set(quiz.results.map((r) => r.key));
              let n = quiz.results.length + 1;
              while (taken.has(`result_${n}`)) n++;
              put({
                ...quiz,
                results: [
                  ...quiz.results,
                  {
                    min: Math.max(...quiz.results.map((r) => r.min)) + 1,
                    key: `result_${n}`,
                    text: newQuestion(spec).options[0]!.text,
                  },
                ],
              });
            }}
          >
            {s.t("builder.quizAddResult")}
          </button>
        </div>
      </div>
    </div>
  );
}
