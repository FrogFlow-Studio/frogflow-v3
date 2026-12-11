import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("карта не обещает кнопку без действия", () => {
  it("страница Сегодня зовёт шаг выдачи и ответ продавца, а не модель", () => {
    const page = readFileSync("src/routes/admin._authed.v4-today.tsx", "utf8");
    // Строка дела с ответом покупателю вынесена в V4CaseRow (её же берёт «Разговоры»).
    const row = readFileSync("src/app/admin/v4-case-row.tsx", "utf8");
    expect(page).toContain("v4AdvanceFn");
    expect(page).toContain("V4CaseRow");
    expect(row).toContain("v4ReplyFn");
    expect(page + row).not.toContain("runAgent");
  });
});
