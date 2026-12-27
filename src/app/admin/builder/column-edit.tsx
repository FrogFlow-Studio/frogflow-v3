import { useState } from "react";
import {
  addOption,
  canDropOption,
  COLORS,
  dropOption,
  editOption,
  moveOption,
  setExpr,
  type Color,
} from "@/core/builder/build/columns";
import type { ColumnType } from "@/core/builder/build/settings";
import type { BotSpec, Lang } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { toneOf } from "./cell-input";
import { pickText, tableTitle } from "./labels";
import type { Screen } from "./shared";

export const TYPES: ColumnType[] = [
  "text",
  "number",
  "money",
  "phone",
  "date",
  "datetime",
  "bool",
  "list",
  "tag",
  "status",
  "photo",
  "file",
  "link",
  "calc",
  "ref",
];

/** Вид столбца и, если это связь, с какой таблицей. */
export function TypeSelect({
  s,
  spec,
  except,
  type,
  target,
  onType,
  onTarget,
}: {
  s: Screen;
  spec: BotSpec;
  /** Таблица, в которую добавляют столбец: на саму себя не ссылаются. */
  except?: string;
  type: ColumnType;
  target: string | undefined;
  onType: (t: ColumnType, target: string | undefined) => void;
  onTarget: (table: string) => void;
}) {
  const tables = Object.keys(spec.tables).filter((k) => k !== except);
  return (
    <span className="block space-y-2">
      <select
        className="input"
        aria-label={s.t("builder.columnType")}
        value={type}
        onChange={(e) => {
          const next = e.target.value as ColumnType;
          onType(next, next === "ref" ? (target ?? tables[0]) : undefined);
        }}
      >
        {TYPES.filter((x) => x !== "ref" || tables.length).map((x) => (
          <option key={x} value={x}>
            {s.t(`builder.type.${x}` as AdminKey)}
          </option>
        ))}
      </select>
      {type === "ref" ? (
        <select
          className="input"
          aria-label={s.t("builder.refTable")}
          value={target}
          onChange={(e) => onTarget(e.target.value)}
        >
          {tables.map((k) => (
            <option key={k} value={k}>
              {tableTitle(s.t, k, spec.tables[k]!.label, s.locale)}
            </option>
          ))}
        </select>
      ) : null}
    </span>
  );
}

/** Владелец пишет названия столбцов в скобках, в описании бота лежат их коды. */
function columnWords(
  spec: BotSpec,
  table: string,
  lang: Lang,
  locale: Screen["locale"],
  only?: string[],
) {
  const fields = spec.tables[table]?.fields ?? {};
  const names = Object.keys(fields)
    .filter((k) => !only || only.includes(k))
    .map((k) => [k, fields[k]!.label[lang] || pickText(fields[k]!.label, locale) || k] as const);
  return {
    list: names.map(([, title]) => `{${title}}`).join(", "),
    show: (text: string, prefix = "") =>
      names.reduce((t, [k, title]) => t.replaceAll(`{${prefix}${k}}`, `{${title}}`), text),
    store: (text: string, prefix = "") =>
      text.replace(/\{([^{}]+)\}/g, (all, word: string) => {
        const hit = names.find(([, title]) => title.toLowerCase() === word.trim().toLowerCase());
        return hit ? `{${prefix}${hit[0]}}` : all;
      }),
  };
}

interface Props {
  s: Screen;
  spec: BotSpec;
  table: string;
  field: string;
  lang: Lang;
  onChange: (next: BotSpec | null, problem?: string) => void;
}

/** Варианты столбца: слово, цвет, порядок, а у статуса ещё и сообщение клиенту. */
export function OptionsEditor({ s, spec, table, field, lang, onChange }: Props) {
  const [word, setWord] = useState("");
  const f = spec.tables[table]?.fields[field];
  if (!f?.options) return null;
  const last = f.options.length - 1;
  const words = columnWords(spec, table, lang, s.locale);
  const add = () => {
    if (!word.trim()) return;
    onChange(addOption(spec, table, field, word));
    setWord("");
  };
  return (
    <div className="space-y-2 border-l-2 border-line pl-3">
      {f.options.map((o, i) => {
        const name = pickText(o.text, s.locale);
        return (
          <div key={o.value} className="space-y-1">
            <div className="flex flex-wrap items-center gap-1">
              <input
                key={o.text[lang]}
                className={`input min-w-32 flex-1 ${toneOf(o.color)}`}
                aria-label={s.t("builder.option")}
                defaultValue={o.text[lang] ?? ""}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (!v) e.target.value = o.text[lang] ?? "";
                  else if (v !== o.text[lang])
                    onChange(editOption(spec, table, field, o.value, { text: [lang, v] }));
                }}
              />
              <select
                className="input w-auto"
                aria-label={s.t("builder.optionColor", { name })}
                value={o.color ?? "gray"}
                onChange={(e) =>
                  onChange(
                    editOption(spec, table, field, o.value, { color: e.target.value as Color }),
                  )
                }
              >
                {COLORS.map((c) => (
                  <option key={c} value={c}>
                    {s.t(`builder.color.${c}` as AdminKey)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-ghost px-2 text-xs"
                aria-label={s.t("builder.optionUp", { name })}
                disabled={i === 0}
                onClick={() => onChange(moveOption(spec, table, field, o.value, -1))}
              >
                ↑
              </button>
              <button
                type="button"
                className="btn-ghost px-2 text-xs"
                aria-label={s.t("builder.optionDown", { name })}
                disabled={i === last}
                onClick={() => onChange(moveOption(spec, table, field, o.value, 1))}
              >
                ↓
              </button>
              {canDropOption(spec, table, field, o.value) ? (
                <button
                  type="button"
                  className="btn-ghost px-2 text-xs"
                  aria-label={s.t("builder.optionDrop", { name })}
                  onClick={() => onChange(dropOption(spec, table, field, o.value))}
                >
                  ✕
                </button>
              ) : null}
            </div>
            {f.type === "status" ? (
              <textarea
                key={`say ${o.say?.[lang] ?? ""}`}
                className="input"
                rows={2}
                aria-label={s.t("builder.optionSay", { name })}
                placeholder={s.t("builder.optionSayHint")}
                defaultValue={words.show(o.say?.[lang] ?? "", "row.")}
                onBlur={(e) => {
                  const say = words.store(e.target.value, "row.");
                  if (say !== (o.say?.[lang] ?? ""))
                    onChange(editOption(spec, table, field, o.value, { say: [lang, say] }));
                }}
              />
            ) : null}
          </div>
        );
      })}
      <div className="flex gap-2">
        <input
          className="input"
          value={word}
          aria-label={s.t("builder.newOption")}
          placeholder={s.t("builder.newOption")}
          onChange={(e) => setWord(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
        />
        <button
          type="button"
          className="btn-secondary text-xs"
          disabled={!word.trim()}
          onClick={add}
        >
          {s.t("builder.add")}
        </button>
      </div>
      {f.type === "status" ? (
        <p className="text-xs text-muted">{s.t("builder.statusHint", { names: words.list })}</p>
      ) : null}
    </div>
  );
}

/** Формула столбца: владелец видит названия, в описании лежат коды столбцов. */
export function CalcEditor({ s, spec, table, field, lang, onChange }: Props) {
  const fields = spec.tables[table]?.fields ?? {};
  const f = fields[field];
  if (f?.type !== "calc") return null;
  const words = columnWords(
    spec,
    table,
    lang,
    s.locale,
    Object.keys(fields).filter(
      (k) => k !== field && ["number", "money", "calc"].includes(fields[k]!.type),
    ),
  );
  const shown = words.show(f.expr ?? "");
  return (
    <div className="border-l-2 border-line pl-3">
      <input
        key={shown}
        className="input"
        aria-label={s.t("builder.formula")}
        defaultValue={shown}
        onBlur={(e) => {
          if (e.target.value !== shown)
            onChange(
              setExpr(spec, table, field, words.store(e.target.value)),
              s.t("builder.badFormula"),
            );
        }}
      />
      <p className="mt-1 text-xs text-muted">{s.t("builder.formulaHint", { names: words.list })}</p>
    </div>
  );
}
