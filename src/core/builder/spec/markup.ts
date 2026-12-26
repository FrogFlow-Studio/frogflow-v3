/**
 * Оформление слов внутри текста: **жирный**, __курсив__, ~~зачёркнутый~~, ||скрытый||,
 * [слова](https://ссылка) и строка с «> » в начале — цитата. Текст с пометками отдельно:
 * в Telegram они уходят через entities, поэтому чужие знаки в тексте ничего не ломают.
 */
export type MarkType =
  "bold" | "italic" | "strikethrough" | "spoiler" | "text_link" | "blockquote" | "pre";
/** Смещение и длина в кодовых единицах UTF-16, как считает Telegram. */
export interface Mark {
  type: MarkType;
  offset: number;
  length: number;
  url?: string;
}
export interface Marked {
  text: string;
  marks: Mark[];
}

/** Знаки разметки в подставленных ответах клиента прячем: оформляет только владелец бота. */
const SIGNS = "*_~|[]()>";
const HIDDEN = 0xe100;
export const shield = (value: string): string =>
  [...value]
    .map((c) => {
      const i = SIGNS.indexOf(c);
      return i < 0 ? c : String.fromCharCode(HIDDEN + i);
    })
    .join("");
const reveal = (s: string): string =>
  s.replace(/[\ue100-\ue108]/g, (c) => SIGNS[c.charCodeAt(0) - HIDDEN] ?? c);

const PAIRS: Array<[string, MarkType]> = [
  ["**", "bold"],
  ["__", "italic"],
  ["~~", "strikethrough"],
  ["||", "spoiler"],
];
const LINK = /\[([^[\]\n]+)\]\(([^()\s]+)\)/y;
const webLink = (raw: string): string | null => {
  try {
    const u = new URL(reveal(raw));
    return u.protocol === "https:" || u.protocol === "http:" || u.protocol === "tg:"
      ? u.href
      : null;
  } catch {
    return null;
  }
};

function inlineMarks(src: string): Marked {
  let text = "";
  const marks: Mark[] = [];
  const take = (inner: Marked, type: MarkType, url?: string) => {
    const offset = text.length;
    marks.push({ type, offset, length: inner.text.length, ...(url ? { url } : {}) });
    marks.push(...inner.marks.map((m) => ({ ...m, offset: m.offset + offset })));
    text += inner.text;
  };
  let i = 0;
  scan: while (i < src.length) {
    for (const [sign, type] of PAIRS) {
      if (!src.startsWith(sign, i)) continue;
      const end = src.indexOf(sign, i + 2);
      const inside = end < 0 ? "" : src.slice(i + 2, end);
      // «2 ** 3» и пустая пара остаются как написаны.
      if (!inside || inside !== inside.trim()) continue;
      take(inlineMarks(inside), type);
      i = end + 2;
      continue scan;
    }
    if (src[i] === "[") {
      LINK.lastIndex = i;
      const m = LINK.exec(src);
      const url = m && webLink(m[2]!);
      if (m && url) {
        take(inlineMarks(m[1]!), "text_link", url);
        i = LINK.lastIndex;
        continue;
      }
    }
    text += src[i++];
  }
  return { text, marks };
}

/** Разбирает разметку. Незакрытые знаки остаются в тексте как есть. */
export function parseMarkup(src: string): Marked {
  // Цитата — подряд идущие строки с «> »; остальное может тянуться через строки.
  const chunks: Array<{ quote: boolean; lines: string[] }> = [];
  for (const line of src.split("\n")) {
    const quote = line.startsWith("> ") && line.trim().length > 1;
    const last = chunks.at(-1);
    const body = quote ? line.slice(2) : line;
    if (last?.quote === quote) last.lines.push(body);
    else chunks.push({ quote, lines: [body] });
  }
  let text = "";
  const marks: Mark[] = [];
  chunks.forEach((chunk, i) => {
    if (i) text += "\n";
    const part = inlineMarks(chunk.lines.join("\n"));
    const offset = text.length;
    if (chunk.quote) marks.push({ type: "blockquote", offset, length: part.text.length });
    marks.push(...part.marks.map((m) => ({ ...m, offset: m.offset + offset })));
    text += part.text;
  });
  return {
    text: reveal(text),
    marks: marks.filter((m) => m.length > 0),
  };
}

/** Пометки одного куска длинного текста. */
export function marksWithin(marks: readonly Mark[], from: number, length: number): Mark[] {
  return marks.flatMap((m) => {
    const start = Math.max(m.offset, from);
    const end = Math.min(m.offset + m.length, from + length);
    return end > start ? [{ ...m, offset: start - from, length: end - start }] : [];
  });
}
