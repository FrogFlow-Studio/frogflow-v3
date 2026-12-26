import { renameBot, setLanguages } from "@/core/builder/build/settings";
import { LANGUAGES, type BotSpec, type Lang } from "@/core/builder/spec";
import type { Screen } from "./shared";

const NAMES: Record<Lang, string> = {
  ru: "Русский",
  kk: "Қазақша",
  uz: "Oʻzbekcha",
  en: "English",
  ky: "Кыргызча",
};

/** Название бота и языки, на которых он говорит. */
export function BotSettings({
  s,
  spec,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  onChange: (next: BotSpec | null) => void;
}) {
  const { languages, defaultLanguage } = spec.bot;
  return (
    <details className="rounded-lg border border-line px-3 py-2">
      <summary className="cursor-pointer text-sm">{s.t("builder.bot")}</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">{s.t("builder.botName")}</span>
          <input
            key={spec.bot.name}
            className="input"
            maxLength={64}
            defaultValue={spec.bot.name}
            onBlur={(e) =>
              e.target.value === spec.bot.name
                ? undefined
                : onChange(renameBot(spec, e.target.value))
            }
          />
        </label>
        <label className="block">
          <span className="label">{s.t("builder.botMain")}</span>
          <select
            className="input"
            value={defaultLanguage}
            onChange={(e) => onChange(setLanguages(spec, languages, e.target.value as Lang))}
          >
            {languages.map((l) => (
              <option key={l} value={l}>
                {NAMES[l]}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="sm:col-span-2">
          <legend className="label">{s.t("builder.botLangs")}</legend>
          <div className="flex flex-wrap gap-3">
            {LANGUAGES.map((l) => (
              <label key={l} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={languages.includes(l)}
                  disabled={l === defaultLanguage}
                  onChange={(e) => {
                    if (!e.target.checked && !window.confirm(s.t("builder.langDrop"))) return;
                    onChange(
                      setLanguages(
                        spec,
                        e.target.checked ? [...languages, l] : languages.filter((x) => x !== l),
                      ),
                    );
                  }}
                />
                {NAMES[l]}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">{s.t("builder.langHint")}</p>
        </fieldset>
      </div>
    </details>
  );
}
