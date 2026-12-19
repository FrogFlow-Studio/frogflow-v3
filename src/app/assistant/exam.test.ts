import { describe, expect, it } from "vitest";
import { EXAM_CASES } from "@/core/assistant/agent/exam-cases";
import { confirmKind, isClosed } from "@/core/assistant/agent/policy";
import { RECIPES } from "@/core/assistant/agent/recipes";
import { catalogMemo } from "@/core/assistant/agent/run";
import { ADMIN_CATALOG } from "./catalog.gen";

/**
 * Экзамен без модели: всё, чем помощник должен выполнить 60 частых просьб
 * продавца, у него есть — функция в каталоге, открыта, видна в памяти, «Да»
 * стоит там, где обещано. Живой экзамен (что выберет модель) —
 * scripts/assistant-exam.ts с ключом.
 */

const TOOLS = new Set(["list_undo", "undo", "find_functions"]);
const byName = new Map(ADMIN_CATALOG.map((e) => [e.name, e]));
const memo = catalogMemo(ADMIN_CATALOG);

describe("экзамен помощника магазина: покрытие", () => {
  it("60 просьб", () => {
    expect(EXAM_CASES).toHaveLength(60);
    expect(new Set(EXAM_CASES.map((c) => c.ask)).size).toBe(60);
  });

  for (const c of EXAM_CASES) {
    it(c.ask, () => {
      for (const name of c.need) {
        if (TOOLS.has(name)) continue;
        const e = byName.get(name);
        expect(e, `${name} нет в каталоге`).toBeDefined();
        expect(isClosed(e!), `${name} закрыта помощнику`).toBe(false);
        expect(memo).toContain(`- ${name} [`);
      }
      const kinds = c.need.map((n) => byName.get(n)).map((e) => (e ? confirmKind(e) : null));
      if (c.yes) expect(kinds).toContain(c.yes);
      else expect(kinds.filter(Boolean)).toEqual([]);
    });
  }

  it("правка товара по частям — запись без «Да», с описанием и входом в памяти", () => {
    const e = byName.get("editProductFn")!;
    expect(e.method).toBe("POST");
    expect(confirmKind(e)).toBeNull();
    const line = memo.split("\n").find((l) => l.startsWith("- editProductFn ["))!;
    expect(line).toContain("Правка товара по частям");
    expect(line).toContain("stockQuantity");
    expect(line).not.toContain("Зовёт ");
  });

  it("каждый рецепт отката — у записи из каталога магазина", () => {
    for (const name of Object.keys(RECIPES)) expect(byName.get(name)?.method, name).toBe("POST");
  });
});
