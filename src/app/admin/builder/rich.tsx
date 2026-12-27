import { useState, type ReactNode } from "react";
import type { Mark } from "@/core/builder/spec/markup";

function Spoiler({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className={open ? "" : "rounded bg-fg/70 text-transparent select-none"}
      onClick={() => setOpen(true)}
    >
      {children}
    </button>
  );
}

function wrap(mark: Mark, inner: ReactNode): ReactNode {
  switch (mark.type) {
    case "bold":
      return <strong>{inner}</strong>;
    case "italic":
      return <em>{inner}</em>;
    case "strikethrough":
      return <s>{inner}</s>;
    case "spoiler":
      return <Spoiler>{inner}</Spoiler>;
    case "text_link":
      return (
        <a href={mark.url} target="_blank" rel="noreferrer" className="text-accent underline">
          {inner}
        </a>
      );
    case "blockquote":
      return <span className="block border-l-2 border-accent pl-2">{inner}</span>;
    case "pre":
      return <code className="font-mono">{inner}</code>;
  }
}

/** Текст с оформлением так, как его покажет Telegram. Пометки вложены друг в друга. */
export function Rich({ text, marks = [] }: { text: string; marks?: Mark[] | undefined }) {
  const build = (from: number, to: number, list: Mark[]): ReactNode[] => {
    const out: ReactNode[] = [];
    let at = from;
    let rest = [...list].sort((a, b) => a.offset - b.offset || b.length - a.length);
    while (rest.length) {
      const [m, ...tail] = rest as [Mark, ...Mark[]];
      const end = m.offset + m.length;
      if (m.offset > at) out.push(text.slice(at, m.offset));
      const inside = tail.filter((x) => x.offset < end);
      out.push(<span key={`${m.offset}:${m.type}`}>{wrap(m, build(m.offset, end, inside))}</span>);
      at = end;
      rest = tail.filter((x) => x.offset >= end);
    }
    if (at < to) out.push(text.slice(at, to));
    return out;
  };
  return <>{build(0, text.length, marks)}</>;
}
