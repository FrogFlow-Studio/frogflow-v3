import { useEffect, useId, useState } from "react";
import { botRefChoicesFn } from "@/app/admin/builder-rows.functions";
import type { BotColumn } from "@/app/admin/builder-tables.server";
import { tagsOf } from "@/core/builder/spec/cells";
import { cellText, pickText } from "./labels";
import { FilePick, Thumb } from "./media";
import type { Screen } from "./shared";

export type Column = Pick<BotColumn, "key" | "label" | "type" | "options" | "ref">;

const TONE: Record<string, string> = {
  gray: "",
  blue: "border-sky-500/30 bg-sky-500/10",
  green: "border-ok/30 bg-ok/10",
  yellow: "border-warn/40 bg-warn/15",
  red: "border-danger/30 bg-danger/10",
};
export const toneOf = (color: string | undefined) => TONE[color ?? "gray"] ?? "";

/** Клетка для чтения: статусы и метки цветом, фото картинкой, ссылка ссылкой. */
export function CellView({
  s,
  column,
  value,
  row,
}: {
  s: Screen;
  column: Column;
  value: string;
  /** Номер строки: по нему открывается файл, который клиент прислал боту. */
  row?: number;
}) {
  if (!value) return null;
  if (column.options) {
    const codes = column.type === "tag" ? tagsOf(value) : [value];
    return (
      <span className="flex flex-wrap gap-1">
        {codes.map((code) => (
          <span
            key={code}
            className={`badge ${toneOf(column.options!.find((o) => o.value === code)?.color)}`}
          >
            {cellText(s.t, { ...column, type: "list" }, code, s.locale)}
          </span>
        ))}
      </span>
    );
  }
  if (column.type === "photo" || column.type === "file") {
    const url =
      value === "file" && row ? `/api/admin/bot-file?row=${row}&field=${column.key}` : null;
    if (url)
      return (
        <a href={url} target="_blank" rel="noreferrer" className="text-accent underline">
          {column.type === "photo" ? (
            <img
              src={url}
              alt={s.t("builder.openFile")}
              loading="lazy"
              className="size-10 rounded-md object-cover"
            />
          ) : (
            s.t("builder.openFile")
          )}
        </a>
      );
    return (
      <Thumb
        media={{ kind: column.type === "photo" ? "photo" : "document", url: value }}
        className="size-10"
      />
    );
  }
  if (column.type === "link" && /^https?:\/\//i.test(value))
    return (
      <a href={value} target="_blank" rel="noreferrer nofollow" className="text-accent underline">
        {value.replace(/^https?:\/\//i, "").slice(0, 40)}
      </a>
    );
  if (["number", "money", "calc"].includes(column.type) && Number.isFinite(Number(value)))
    return (
      <span className="tabular-nums">
        {Number(value).toLocaleString(s.locale, { maximumFractionDigits: 2 })}
      </span>
    );
  return <>{cellText(s.t, column, value, s.locale)}</>;
}

/** Клетка для правки: у каждого вида столбца свой ввод. */
export function CellInput({
  s,
  column,
  label,
  value,
  onChange,
  choices,
  blank,
  placeholder,
}: {
  s: Screen;
  column: Column;
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Строки связанной таблицы, если экран их уже знает; иначе спросим сервер. */
  choices?: string[] | undefined;
  blank?: boolean;
  placeholder?: string | undefined;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  if (column.type === "tag") {
    const on = tagsOf(value);
    return (
      <span role="group" aria-label={label} className="flex flex-wrap gap-2">
        {column.options?.map((o) => (
          <label key={o.value} className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={on.includes(o.value)}
              onChange={(e) =>
                onChange(
                  (column.options ?? [])
                    .map((x) => x.value)
                    .filter((v) => (v === o.value ? e.target.checked : on.includes(v)))
                    .join(", "),
                )
              }
            />
            {pickText(o.text, s.locale)}
          </label>
        ))}
      </span>
    );
  }
  if (column.options || column.type === "bool") {
    const list = column.options
      ? column.options.map((o) => [o.value, pickText(o.text, s.locale)] as const)
      : ([
          ["true", s.t("builder.yes")],
          ["false", s.t("builder.no")],
        ] as const);
    return (
      <select
        className="input min-w-28"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{s.t("builder.notChosen")}</option>
        {list.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    );
  }
  const pick = (
    <FilePick
      s={s}
      accept={column.type === "photo" ? "image/jpeg,image/png" : "*/*"}
      photoOnly={column.type === "photo"}
      onPick={(m) => onChange(m.url)}
    />
  );
  if (column.type === "photo" || column.type === "file")
    return (
      <div role="group" aria-label={label} className="space-y-2">
        {value ? (
          <span className="flex items-center gap-2">
            {value === "file" ? (
              <span className="text-sm text-muted">{s.t("builder.clientFile")}</span>
            ) : (
              <CellView s={s} column={column} value={value} />
            )}
            <button type="button" className="btn-ghost text-xs" onClick={() => onChange("")}>
              {s.t("builder.media.remove")}
            </button>
          </span>
        ) : null}
        {value ? (
          <details>
            <summary className="cursor-pointer text-xs text-muted">
              {s.t("builder.replaceFile")}
            </summary>
            {pick}
          </details>
        ) : (
          pick
        )}
      </div>
    );
  if (column.type === "ref")
    return (
      <RefInput
        s={s}
        table={column.ref ?? ""}
        label={label}
        value={value}
        onChange={onChange}
        choices={choices}
      />
    );
  return (
    <input
      className={`input min-w-28 ${blank ? "ring-1 ring-warn" : ""}`}
      aria-label={label}
      inputMode={
        column.type === "number" || column.type === "money"
          ? "decimal"
          : column.type === "phone"
            ? "tel"
            : column.type === "link"
              ? "url"
              : undefined
      }
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onChange(draft);
      }}
    />
  );
}

/** Строка другой таблицы: подсказывает названия, но не мешает вписать своё. */
function RefInput({
  s,
  table,
  label,
  value,
  onChange,
  choices,
}: {
  s: Screen;
  table: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  choices?: string[] | undefined;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [found, setFound] = useState<string[]>([]);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  useEffect(() => {
    if (choices || !table) return;
    let on = true;
    const timer = setTimeout(() => {
      // Подсказка — удобство: без неё значение можно вписать руками.
      botRefChoicesFn({ data: { table, q: draft.slice(0, 100) } })
        .then((r) => {
          if (on) setFound(r.choices);
        })
        .catch(() => {});
    }, 250);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [draft, table, choices]);
  return (
    <>
      <input
        className="input min-w-28"
        aria-label={label}
        list={id}
        placeholder={s.t("builder.refHint")}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== value) onChange(draft);
        }}
      />
      <datalist id={id}>
        {(choices ?? found).map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
    </>
  );
}
