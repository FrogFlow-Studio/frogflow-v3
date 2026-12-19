import type Anthropic from "@anthropic-ai/sdk";

/**
 * Ответ помощника блоками (этап 3 переделки, Яков 19.12: «не чат из 2000-х»):
 * таблица, карточка, ссылка на раздел панели. Модель кладёт их инструментом
 * show, окно рисует их под текстом ответа. Всё содержимое — текст (React его
 * экранирует), ссылки — только на страницы своей панели (/admin/… у магазина,
 * /operator/… у пульта), без адреса сайта и параметров: чужой адрес из данных
 * покупателя сюда не пройдёт.
 */

export type Cell = string | number | null;

export type AnswerBlock =
  | { type: "table"; title?: string; columns: string[]; rows: Cell[][] }
  | { type: "card"; title: string; lines: { label: string; value: string }[]; href?: string }
  | { type: "link"; label: string; href: string };

export const BLOCK_LIMITS = { blocks: 4, columns: 6, rows: 30, lines: 10, text: 200 } as const;

const PATH = /^\/(admin|operator)(\/[A-Za-z0-9._~-]+)*\/?$/;

/** Ссылка на страницу своей панели или null. */
export function panelHref(v: unknown, scope: "admin" | "operator"): string | null {
  if (typeof v !== "string" || v.length > 200 || !PATH.test(v)) return null;
  return v.startsWith(`/${scope}`) && !v.includes("..") ? v : null;
}

const str = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s.slice(0, BLOCK_LIMITS.text) : null;
};

const cell = (v: unknown): Cell =>
  typeof v === "number" && Number.isFinite(v) ? v : v == null ? null : str(String(v));

/** Один блок от модели → проверенный блок или причина отказа (её видит модель). */
export function cleanBlock(
  raw: unknown,
  scope: "admin" | "operator",
): AnswerBlock | { error: string } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (b.type === "table") {
    const columns = Array.isArray(b.columns) ? b.columns.map(str) : [];
    if (!columns.length || columns.length > BLOCK_LIMITS.columns || columns.some((c) => !c))
      return { error: `table: 1–${BLOCK_LIMITS.columns} непустых columns` };
    if (!Array.isArray(b.rows) || !b.rows.length) return { error: "table: нужны rows" };
    const rows = b.rows
      .slice(0, BLOCK_LIMITS.rows)
      .map((r) => columns.map((_, i) => cell(Array.isArray(r) ? r[i] : null)));
    const title = str(b.title);
    return { type: "table", ...(title ? { title } : {}), columns: columns as string[], rows };
  }
  if (b.type === "card") {
    const title = str(b.title);
    if (!title) return { error: "card: нужен title" };
    const lines = (Array.isArray(b.lines) ? b.lines : [])
      .slice(0, BLOCK_LIMITS.lines)
      .map((l) => {
        const o = (l && typeof l === "object" ? l : {}) as Record<string, unknown>;
        return { label: str(o.label), value: str(o.value) };
      })
      .filter((l): l is { label: string; value: string } => Boolean(l.label && l.value));
    if (b.href !== undefined && !panelHref(b.href, scope))
      return { error: `card: href — только страница своей панели (/${scope}/…), без параметров` };
    const href = panelHref(b.href, scope);
    return { type: "card", title, lines, ...(href ? { href } : {}) };
  }
  if (b.type === "link") {
    const label = str(b.label);
    const href = panelHref(b.href, scope);
    if (!label || !href)
      return { error: `link: нужны label и href страницы своей панели (/${scope}/…)` };
    return { type: "link", label, href };
  }
  return { error: "type: table, card или link" };
}

/** Коротко о блоках для памяти разговора: модель в следующей реплике знает, что показала. */
export function blocksNote(blocks: AnswerBlock[]): string {
  return blocks
    .map((b) =>
      b.type === "table"
        ? `[таблица${b.title ? ` «${b.title}»` : ""}: ${b.rows.length} строк]`
        : b.type === "card"
          ? `[карточка «${b.title}»]`
          : `[ссылка «${b.label}»]`,
    )
    .join(" ");
}

export const SHOW_TOOL: Anthropic.Tool = {
  name: "show",
  description:
    "Показать человеку под ответом таблицу, карточку или ссылку на раздел панели. Списки (заказы, товары, покупатели) — таблицей, один объект (заказ, товар, клиент) — карточкой, «где это найти» — ссылкой. До 4 блоков за ответ; таблица до 6 колонок и 30 строк. href — только путь страницы своей панели из <functions> (Страница: …), без адреса сайта и параметров. Текст ответа после show — коротко, без повтора таблицы.",
  input_schema: {
    type: "object",
    properties: {
      blocks: {
        type: "array",
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["table", "card", "link"] },
            title: { type: "string" },
            columns: { type: "array", items: { type: "string" } },
            rows: { type: "array", items: { type: "array", items: {} } },
            lines: {
              type: "array",
              items: {
                type: "object",
                properties: { label: { type: "string" }, value: { type: "string" } },
                required: ["label", "value"],
              },
            },
            label: { type: "string" },
            href: { type: "string" },
          },
          required: ["type"],
        },
      },
    },
    required: ["blocks"],
  },
};
