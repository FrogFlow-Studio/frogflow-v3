import { useState } from "react";
import { MAX_PAIRS, setSetting, type Pair, type Setting } from "@/core/builder/build/settings";
import { SHEET_SCRIPT } from "@/core/builder/sheet-script";
import type { BotSpec } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { VarText } from "./fields";
import type { Screen } from "./shared";

/** Что уходит в чужой сервис: название поля и значение с ответами клиента. */
export function PairsField({
  s,
  spec,
  id,
  onChange,
  set,
}: {
  s: Screen;
  spec: BotSpec;
  id: string;
  onChange: (next: BotSpec | null, why?: string) => void;
  set: Extract<Setting, { kind: "pairs" }>;
}) {
  const put = (value: Pair[]) =>
    onChange(setSetting(spec, id, set.key, value), s.t("builder.pairHint"));
  const change = (i: number, next: Partial<Pair>) =>
    put(set.value.map((x, n) => (n === i ? { ...x, ...next } : x)));
  const add = () => {
    let n = set.value.length + 1;
    const taken = new Set(set.value.map((x) => x.name));
    while (taken.has(s.t("builder.pairNew", { n }))) n++;
    put([...set.value, { name: s.t("builder.pairNew", { n }), value: "" }]);
  };
  return (
    <fieldset>
      <legend className="label">{s.t("builder.set.fields")}</legend>
      <div className="space-y-3">
        {set.value.map((x, i) => (
          <div key={x.name} className="rounded-lg border border-line p-3">
            <div className="flex items-center gap-2">
              <input
                className="input"
                aria-label={s.t("builder.pairName", { n: i + 1 })}
                maxLength={60}
                defaultValue={x.name}
                onBlur={(e) =>
                  e.target.value.trim() === x.name ? undefined : change(i, { name: e.target.value })
                }
              />
              <button
                type="button"
                className="btn-ghost shrink-0 px-2"
                aria-label={s.t("builder.pairRemove", { field: x.name })}
                onClick={() => put(set.value.filter((_, n) => n !== i))}
              >
                ✕
              </button>
            </div>
            <div className="mt-2">
              <VarText
                s={s}
                spec={spec}
                label={s.t("builder.pairValue", { field: x.name })}
                value={x.value}
                vars={set.vars}
                onChange={(value) => change(i, { value })}
              />
            </div>
          </div>
        ))}
        {set.value.length < MAX_PAIRS ? (
          <button type="button" className="btn-ghost text-sm" onClick={add}>
            {s.t("builder.pairAdd")}
          </button>
        ) : null}
      </div>
      <SheetHelp s={s} />
    </fieldset>
  );
}

/** Как подключить Google Таблицу: шаги и готовый код. */
function SheetHelp({ s }: { s: Screen }) {
  const [copied, setCopied] = useState(false);
  return (
    <details className="mt-3 rounded-lg border border-line p-3 text-sm">
      <summary className="cursor-pointer font-medium">{s.t("builder.sheet.title")}</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        {[1, 2, 3, 4].map((n) => (
          <li key={n}>{s.t(`builder.sheet.step${n}` as AdminKey)}</li>
        ))}
      </ol>
      <pre className="mt-2 max-h-40 overflow-auto rounded-md border border-line p-2 text-xs">
        {SHEET_SCRIPT}
      </pre>
      <button
        type="button"
        className="btn-ghost mt-2 text-sm"
        onClick={() => {
          navigator.clipboard?.writeText(SHEET_SCRIPT).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        {s.t(copied ? "builder.sheet.copied" : "builder.sheet.copy")}
      </button>
      <p className="mt-2 text-xs text-muted">{s.t("builder.sheet.note")}</p>
    </details>
  );
}
