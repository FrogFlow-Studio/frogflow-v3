import { setSetting, type Setting } from "@/core/builder/build/settings";
import { isChoice } from "@/core/builder/spec/cells";
import type { BotSpec } from "@/core/builder/spec";
import { VarText } from "./fields";
import { columnTitle, pickText } from "./labels";
import type { Screen } from "./shared";

/** Что записать в найденную строку: отмеченные столбцы и новое значение каждого. */
export function CellsField({
  s,
  spec,
  id,
  onChange,
  set,
}: {
  s: Screen;
  spec: BotSpec;
  id: string;
  onChange: (next: BotSpec | null) => void;
  set: Extract<Setting, { kind: "cells" }>;
}) {
  const main = spec.bot.defaultLanguage;
  const fields = Object.entries(spec.tables[set.table]?.fields ?? {}).filter(
    ([, f]) => f.type !== "calc",
  );
  const put = (value: Record<string, string>) => onChange(setSetting(spec, id, set.key, value));
  return (
    <fieldset>
      <legend className="label">{s.t("builder.set.set")}</legend>
      <div className="space-y-2">
        {fields.map(([k, f]) => {
          const on = Object.hasOwn(set.value, k);
          const title = columnTitle(s.t, k, f.label, s.locale);
          const { [k]: _, ...rest } = set.value;
          return (
            <div key={k}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    put(
                      e.target.checked
                        ? { ...set.value, [k]: isChoice(f) ? f.options[0]!.value : "" }
                        : rest,
                    )
                  }
                />
                {title}
              </label>
              {on ? (
                <div className="mt-1 pl-6">
                  {isChoice(f) && f.type !== "tag" ? (
                    <select
                      className="input"
                      aria-label={s.t("builder.newValue", { field: title })}
                      value={set.value[k]}
                      onChange={(e) => put({ ...set.value, [k]: e.target.value })}
                    >
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {pickText(o.text, s.locale, main)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <VarText
                      s={s}
                      spec={spec}
                      label={s.t("builder.newValue", { field: title })}
                      value={set.value[k] ?? ""}
                      vars={set.vars}
                      onChange={(v) => put({ ...set.value, [k]: v })}
                    />
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
