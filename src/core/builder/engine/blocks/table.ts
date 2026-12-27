import type { Lang } from "@/core/builder/spec";
import { rowWords, withCalc } from "@/core/builder/spec/cells";
import type { Block, BlockContext, Row, Value } from "../types";

/**
 * Блок «table.show»: таблица прямо в сообщении (расписание, цены, итоги). Строки берутся из
 * таблицы бота, рисуются ровными столбцами моноширинным шрифтом.
 *
 * params:
 *   table    откуда брать строки
 *   columns  поля, 1–4, по порядку; заголовки: headers {ru,...}[] той же длины, иначе имена полей
 *   headers  подписи столбцов, необязательно
 *   where    { поле: "шаблон" } — только строки, где поле равно значению, например {event: "{event.name}"}
 *   mine     true — только строки этого гостя (его записи, заказы, билеты)
 *   sort     поле сортировки; desc: true — по убыванию
 *   limit    сколько строк показать, 1–30, по умолчанию 15
 *   text     {ru,...} подпись над таблицей; empty {ru,...} — если строк нет
 * Сколько строк не поместилось, бот пишет под таблицей, молча ничего не отрезает.
 */
type Text = Partial<Record<Lang, string>>;
const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((s) => typeof s === "string");

const CELL = 18;
/** Сообщение Telegram не длиннее 4096 знаков; оставляем место подписи и строке «ещё N». */
const MONO_LIMIT = 3200;

const TEXT: Record<"empty" | "more", Text> = {
  empty: {
    ru: "Пока пусто.",
    kk: "Әзірге бос.",
    uz: "Hozircha bo'sh.",
    en: "Nothing here yet.",
    ky: "Азырынча бош.",
  },
  more: {
    ru: "И ещё {0}.",
    kk: "Тағы {0}.",
    uz: "Yana {0} ta.",
    en: "And {0} more.",
    ky: "Дагы {0}.",
  },
};

const cell = (v: Value | undefined) => {
  const s = v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ");
  return s.length > CELL ? `${s.slice(0, CELL - 1)}…` : s;
};

function compare(a: Value | undefined, b: Value | undefined): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a ?? "").localeCompare(String(b ?? ""), "ru");
}

/** Ровные столбцы: ширина по самому длинному значению, между столбцами два пробела. */
export function monoTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const line = (cells: string[]) =>
    cells
      .map((c, i) => c.padEnd(widths[i]!))
      .join("  ")
      .trimEnd();
  return [line(headers), widths.map((w) => "─".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}

async function allRows(ctx: BlockContext, table: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let offset = 0; ; offset += 200) {
    const page = await ctx.store.listRecords(table, { offset, limit: 200 });
    out.push(...page.map((r) => withCalc(ctx.tables[table], r.row)));
    if (page.length < 200) break;
  }
  return out;
}

export const tableShow: Block = {
  async run(ctx) {
    const p = ctx.params;
    const table = typeof p.table === "string" ? p.table : "";
    const columns = Array.isArray(p.columns)
      ? p.columns.filter((c): c is string => typeof c === "string").slice(0, 4)
      : [];
    if (!table || !columns.length) return "fail";
    const headers = columns.map((c, i) => {
      const h = Array.isArray(p.headers) ? (p.headers[i] as unknown) : undefined;
      return isText(h) ? ctx.t(h) || c : c;
    });

    let rows = await allRows(ctx, table);
    if (p.where && typeof p.where === "object") {
      const where = Object.entries(p.where as Record<string, unknown>).map(
        ([k, v]) => [k, ctx.stored(String(v ?? ""))] as const,
      );
      rows = rows.filter((r) => where.every(([k, v]) => String(r[k] ?? "") === v));
    }
    if (p.mine === true) {
      const me = ctx.conv.chatId;
      rows = rows.filter((r) => String(r.chat_id ?? r.chat ?? "") === me);
    }
    if (typeof p.sort === "string") {
      const key = p.sort;
      rows.sort((a, b) => compare(a[key], b[key]) * (p.desc === true ? -1 : 1));
    }
    const caption = isText(p.text) ? ctx.t(p.text) : "";
    if (!rows.length) {
      ctx.effects.messages.push({
        chatId: ctx.conv.chatId,
        text: [caption, ctx.t(isText(p.empty) ? p.empty : TEXT.empty)].filter(Boolean).join("\n\n"),
      });
      return "next";
    }
    const limit = typeof p.limit === "number" && p.limit >= 1 ? Math.min(p.limit, 30) : 15;
    const words = rows.slice(0, limit).map((r) => rowWords(ctx.tables[table], r, ctx.conv.lang));
    let shown = words.map((r) => columns.map((c) => cell(r[c])));
    let mono = monoTable(headers, shown);
    while (mono.length > MONO_LIMIT && shown.length > 1) {
      shown = shown.slice(0, -1);
      mono = monoTable(headers, shown);
    }
    const rest = rows.length - shown.length;
    ctx.effects.messages.push({
      chatId: ctx.conv.chatId,
      text: caption,
      mono,
      ...(rest > 0 ? { after: ctx.t(TEXT.more).replace("{0}", String(rest)) } : {}),
    });
    return "next";
  },
};
