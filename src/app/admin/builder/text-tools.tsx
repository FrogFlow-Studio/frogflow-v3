import type { RefObject } from "react";
import type { AdminKey } from "@/app/i18n/admin";
import type { Screen } from "./shared";

const WRAP = [
  { key: "bold", icon: "Ж", sign: "**", face: "font-bold" },
  { key: "italic", icon: "К", sign: "__", face: "italic" },
  { key: "strike", icon: "З", sign: "~~", face: "line-through" },
  { key: "spoiler", icon: "▒▒", sign: "||", face: "text-muted" },
] as const;

/** Обернуть выделенное знаками оформления или снять их, если они уже стоят. */
export function wrapWith(value: string, from: number, to: number, sign: string, words: string) {
  const n = sign.length;
  if (value.slice(from - n, from) === sign && value.slice(to, to + n) === sign)
    return {
      value: value.slice(0, from - n) + value.slice(from, to) + value.slice(to + n),
      from: from - n,
      to: to - n,
    };
  const picked = value.slice(from, to);
  // Пробелы по краям выделения остаются снаружи: знаки ставятся вплотную к словам.
  const inner = picked.trim() || words;
  const lead = picked.trim() ? picked.length - picked.trimStart().length : 0;
  const start = from + lead;
  const tail = picked.trim() ? value.slice(start + inner.length) : value.slice(to);
  return {
    value: value.slice(0, start) + sign + inner + sign + tail,
    from: start + n,
    to: start + n + inner.length,
  };
}

/** Сделать строки под выделением цитатой или вернуть обычными. */
export function quoteLines(value: string, from: number, to: number) {
  const start = value.lastIndexOf("\n", from - 1) + 1;
  const after = value.indexOf("\n", to);
  const end = after < 0 ? value.length : after;
  const lines = value.slice(start, end).split("\n");
  const off = lines.every((l) => l.startsWith("> "));
  const body = lines.map((l) => (off ? l.slice(2) : `> ${l}`)).join("\n");
  return {
    value: value.slice(0, start) + body + value.slice(end),
    from: start,
    to: start + body.length,
  };
}

export function TextTools({
  s,
  field,
  value,
  onChange,
}: {
  s: Screen;
  field: RefObject<(HTMLTextAreaElement & HTMLInputElement) | null>;
  value: string;
  onChange: (value: string) => void;
}) {
  const edit = (
    make: (from: number, to: number) => { value: string; from: number; to: number } | null,
  ) => {
    const el = field.current;
    const at = el?.selectionStart ?? value.length;
    const r = make(at, el?.selectionEnd ?? at);
    if (!r) return;
    onChange(r.value);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(r.from, r.to);
    });
  };
  const words = s.t("builder.fmt.words");
  const look =
    "min-h-9 min-w-9 rounded-md border border-line px-2 text-sm hover:border-accent focus-visible:outline-2";
  return (
    <div className="mb-1 flex flex-wrap gap-1">
      {WRAP.map((w) => (
        <button
          key={w.key}
          type="button"
          className={look}
          title={s.t(`builder.fmt.${w.key}` as AdminKey)}
          aria-label={s.t(`builder.fmt.${w.key}` as AdminKey)}
          onClick={() => edit((from, to) => wrapWith(value, from, to, w.sign, words))}
        >
          <span className={w.face}>{w.icon}</span>
        </button>
      ))}
      <button
        type="button"
        className={look}
        title={s.t("builder.fmt.quote")}
        aria-label={s.t("builder.fmt.quote")}
        onClick={() => edit((from, to) => quoteLines(value, from, to))}
      >
        ❝
      </button>
      <button
        type="button"
        className={look}
        title={s.t("builder.fmt.link")}
        aria-label={s.t("builder.fmt.link")}
        onClick={() =>
          edit((from, to) => {
            const url = window.prompt(s.t("builder.fmt.linkAsk"), "https://")?.trim();
            if (!url || !/^https?:\/\/[^\s()]+$/.test(url)) return null;
            const inner = value.slice(from, to).trim() || words;
            const put = `[${inner}](${url})`;
            return {
              value: value.slice(0, from) + put + value.slice(to),
              from: from + 1,
              to: from + 1 + inner.length,
            };
          })
        }
      >
        🔗
      </button>
    </div>
  );
}
