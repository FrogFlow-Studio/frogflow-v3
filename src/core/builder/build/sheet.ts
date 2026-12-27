import { parseCsv } from "@/core/catalog/import";
import type { Field, LocalText } from "../spec";
import { readCell } from "../spec/cells";

/**
 * Строки таблицы из файла Excel или CSV: первая строка файла называет столбцы, каждая строка
 * проверяется отдельно. Чистая часть: ею пользуются и предпросмотр, и запись на сервере.
 */

/** Больше за раз не берём: столько строк ещё можно просмотреть глазами. */
export const SHEET_ROWS = 2000;

export type SheetField = Pick<Field, "type" | "options"> & { key: string; label: LocalText | null };
export type SheetRow = Record<string, string | number | boolean | null>;
export interface SheetProblem {
  /** Номер строки в файле, как его видит Excel. */
  line: number;
  column: string;
  value: string;
}
export interface Sheet {
  rows: SheetRow[];
  problems: SheetProblem[];
  /** Заголовки файла, для которых в таблице нет столбца: эти данные не загрузятся. */
  unknown: string[];
  /** Столбцы, которые нашлись в файле. */
  found: string[];
  /** В файле больше строк, чем можно за раз. */
  tooMany: boolean;
}

const plain = (s: string) => s.trim().toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ");

export function readSheet(fields: SheetField[], csv: string): Sheet {
  const [head = [], ...lines] = parseCsv(csv);
  const open = fields.filter((f) => f.type !== "calc");
  const at = head.map((title) =>
    open.find(
      (f) =>
        plain(title) !== "" &&
        [f.key, ...Object.values(f.label ?? {})].some((x) => x && plain(x) === plain(title)),
    ),
  );
  // Два одинаковых заголовка: верим первому, второй показываем как лишний.
  const column = at.map((f, i) => (f && at.indexOf(f) === i ? f : undefined));
  const out: Sheet = {
    rows: [],
    problems: [],
    unknown: head.filter((t, i) => t.trim() && !column[i]).map((t) => t.trim()),
    found: column.flatMap((f) => (f ? [f.key] : [])),
    tooMany: lines.length > SHEET_ROWS,
  };
  if (!out.found.length || out.tooMany) return out;
  lines.forEach((cells, i) => {
    const row: SheetRow = {};
    const bad: SheetProblem[] = [];
    column.forEach((f, c) => {
      if (!f) return;
      // Наша выгрузка прячет знак формулы за апострофом: при возврате он не нужен.
      const raw = (cells[c] ?? "").replace(/^'(?=[=+\-@])/, "");
      const v = readCell(f, raw);
      if (v === undefined) bad.push({ line: i + 2, column: f.key, value: raw.slice(0, 60) });
      else row[f.key] = v;
    });
    if (bad.length) out.problems.push(...bad);
    else if (Object.values(row).some((v) => v !== null)) out.rows.push(row);
  });
  return out;
}
