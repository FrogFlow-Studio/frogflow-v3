import { cellCode, cellWords, rowWords, withCalc } from "@/core/builder/spec/cells";
import type { Lang } from "@/core/builder/spec";
import type { Block, BlockContext, Row, StoredRow } from "../types";

/**
 * Блоки, которыми бот сам работает со строками своих таблиц.
 *
 * table.find   найти строку: одну кладёт в saveAs, из нескольких клиент выбирает кнопкой, нет — onFail
 *   table; by — столбец, value — что искать (шаблон); mine — только строки этого клиента;
 *   label — столбец для подписи кнопки; text — вопрос, когда строк несколько
 * table.change поменять столбцы найденной строки: row — переменная со строкой, set {столбец: шаблон}
 * table.drop   убрать найденную строку. Из таблицы она уходит, в базе остаётся отмеченной.
 * Менять и убирать можно только строки с номером, то есть те, что добавил сам бот.
 */
const PAGE = 8;
const TEXT: Record<"which" | "more", Partial<Record<Lang, string>>> = {
  which: {
    ru: "Нашлось несколько. Что выбрать?",
    kk: "Бірнешеуі табылды. Қайсысы?",
    uz: "Bir nechtasi topildi. Qaysi biri?",
    en: "Several found. Which one?",
    ky: "Бир нечеси табылды. Кайсынысы?",
  },
  more: { ru: "Ещё", kk: "Тағы", uz: "Yana", en: "More", ky: "Дагы" },
};

/** Строка, которую бот или продавец убрал: её нет ни у клиента, ни в таблице. */
export const DROPPED = "_gone";

const plain = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/\s+/g, " ");
/** Телефон пишут по-разному: 8 701…, +7 (701)… Сравниваем десять последних цифр. */
const phone = (v: unknown) => {
  const digits = String(v ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

async function matching(ctx: BlockContext, table: string): Promise<StoredRow[]> {
  const p = ctx.params;
  const by = typeof p.by === "string" ? p.by : null;
  const field = by ? ctx.tables[table]?.fields[by] : undefined;
  const norm = field?.type === "phone" ? phone : plain;
  const want = by ? norm(ctx.stored(String(p.value ?? ""))) : "";
  // Пустой ответ клиента не должен открывать ему первую попавшуюся строку.
  if (by && !want) return [];
  if (!by && p.mine !== true) return [];
  const fits = (r: Row) =>
    (p.mine !== true || String(r.chat_id ?? r.chat ?? "") === ctx.conv.chatId) &&
    (!by || norm(r[by]) === want || plain(cellWords(field, r[by], ctx.conv.lang)) === want);
  const out: StoredRow[] = [];
  for (let offset = 0; ; offset += 200) {
    const page = await ctx.store.listRecords(table, { offset, limit: 200 });
    out.push(...page.map((r) => ({ id: r.id, row: withCalc(ctx.tables[table], r.row) })));
    if (page.length < 200) break;
  }
  return out.filter((r) => fits(r.row));
}

const str = (v: unknown, or = "") => (typeof v === "string" && v ? v : or);

export const tableFind: Block = {
  async run(ctx, input) {
    const table = str(ctx.params.table);
    const saveAs = str(ctx.params.saveAs, "found");
    const found = await matching(ctx, table);
    const [, , kind, arg] = input?.kind === "callback" ? input.data.split(":") : [];
    const chosen = kind === "r" ? found.find((r) => r.id === arg) : undefined;
    if (input && !kind) return "wait";
    const only = chosen ?? (found.length === 1 ? found[0] : undefined);
    if (only) {
      ctx.conv.vars[saveAs] = only.row;
      return "next";
    }
    if (!found.length) {
      delete ctx.conv.vars[saveAs];
      return "fail";
    }
    const from = kind === "m" ? Math.max(0, Number(arg) || 0) : 0;
    const fields = Object.keys(ctx.tables[table]?.fields ?? {});
    const label = str(ctx.params.label, fields[0]);
    const shown = found.slice(from, from + PAGE);
    ctx.effects.messages.push({
      chatId: ctx.conv.chatId,
      text: ctx.t((ctx.params.text as typeof TEXT.which | undefined) ?? TEXT.which),
      buttons: [
        ...shown.map((r) => ({
          text:
            String(rowWords(ctx.tables[table], r.row, ctx.conv.lang)[label] ?? "").slice(0, 60) ||
            `№ ${r.id}`,
          data: ctx.callback(`r:${r.id}`),
        })),
        ...(found.length > from + PAGE
          ? [{ text: ctx.t(TEXT.more), data: ctx.callback(`m:${from + PAGE}`) }]
          : []),
      ],
    });
    return "wait";
  },
};

/** Строка из переменной; без номера её не найти, значит и менять нечего. */
function held(
  ctx: BlockContext,
): { name: string; table: string; row: Row & { id: string } } | null {
  const name = str(ctx.params.row, "found");
  const row = ctx.conv.vars[name];
  if (typeof row !== "object" || row === null || typeof row.id !== "string") return null;
  return { name, table: str(ctx.params.table), row: row as Row & { id: string } };
}

export const tableChange: Block = {
  async run(ctx) {
    const it = held(ctx);
    // Время записи и оплату меняют свои блоки: просто переписать строку мало.
    if (!it || it.row.units || String(it.row.key ?? "").startsWith("booking:")) return "fail";
    const set: Row = {};
    for (const [key, tpl] of Object.entries((ctx.params.set as Record<string, string>) ?? {}))
      if (key !== "id" && key !== "chat_id")
        set[key] = cellCode(ctx.tables[it.table]?.fields[key], ctx.stored(tpl));
    ctx.effects.updates.push({ table: it.table, id: it.row.id, set });
    ctx.conv.vars[it.name] = withCalc(ctx.tables[it.table], { ...it.row, ...set });
    return "next";
  },
};

export const tableDrop: Block = {
  async run(ctx) {
    const it = held(ctx);
    if (!it || it.row.units || String(it.row.key ?? "").startsWith("booking:")) return "fail";
    ctx.effects.updates.push({ table: it.table, id: it.row.id, set: { [DROPPED]: true } });
    delete ctx.conv.vars[it.name];
    return "next";
  },
};
