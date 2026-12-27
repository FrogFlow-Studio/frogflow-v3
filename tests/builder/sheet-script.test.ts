import { describe, expect, it } from "vitest";
import { SHEET_SCRIPT } from "@/core/builder/sheet-script";

/** Скрипт исполняется как есть, подменена только сама таблица Google. */
function sheet() {
  const cells: unknown[][] = [];
  const width = () => Math.max(0, ...cells.map((r) => r.length));
  const page = {
    getLastRow: () => cells.length,
    getLastColumn: width,
    getRange: (r: number, c: number, h: number, w: number) => ({
      getValues: () =>
        Array.from({ length: h }, (_, i) =>
          Array.from({ length: w }, (_, j) => cells[r - 1 + i]?.[c - 1 + j] ?? ""),
        ),
      setValues: (v: unknown[][]) =>
        v.forEach((line, i) => {
          const row = (cells[r - 1 + i] ??= []);
          line.forEach((x, j) => (row[c - 1 + j] = x));
        }),
    }),
  };
  const doPost = new Function(
    "SpreadsheetApp",
    "LockService",
    "ContentService",
    `${SHEET_SCRIPT}; return doPost;`,
  )(
    { getActiveSpreadsheet: () => ({ getSheets: () => [page] }) },
    { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    {
      MimeType: { JSON: "json" },
      createTextOutput: (text: string) => ({ setMimeType: () => text }),
    },
  ) as (e: unknown) => string;
  const post = (id: string, data: Record<string, string>, more = {}) =>
    JSON.parse(
      doPost({
        postData: {
          contents: JSON.stringify({ id, at: "2026-12-27", chat_id: "7", data, ...more }),
        },
      }),
    ) as unknown;
  return { cells, post };
}

describe("код для Google Таблицы", () => {
  it("столбцы заводит сам, новое поле дописывает справа", () => {
    const s = sheet();
    expect(s.post("a", { Имя: "Айгуль" })).toEqual({ ok: true, row: 2 });
    s.post("b", { Имя: "Данияр", Город: "Алматы" });
    expect(s.cells[0]).toEqual(["ID", "Date", "Chat", "Имя", "Город"]);
    expect(s.cells[2]).toEqual(["b", "2026-12-27", "7", "Данияр", "Алматы"]);
  });

  it("повтор той же отправки второй строки не даёт", () => {
    const s = sheet();
    s.post("a", { Имя: "Айгуль" });
    expect(s.post("a", { Имя: "Айгуль" })).toEqual({ ok: true, row: 2 });
    expect(s.cells).toHaveLength(2);
  });

  it("формула от клиента остаётся текстом, телефон не теряет плюс, число остаётся числом", () => {
    const s = sheet();
    s.post("a", { x: "=IMPORTXML(1)", tel: "+77001234567", n: "-5", d: "-A1" });
    expect(s.cells[1]!.slice(3)).toEqual(["'=IMPORTXML(1)", "'+77001234567", "-5", "'-A1"]);
  });

  it("проба помечена", () => {
    const s = sheet();
    s.post("a", { x: "1" }, { test: true });
    expect(s.cells[0]).toContain("Test");
  });
});
