import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OUT, render } from "../../../scripts/assistant-catalog";
import { ADMIN_CATALOG, LOADERS, OPERATOR_CATALOG } from "./catalog.gen";

/**
 * Помощник умеет всё, что умеет панель, только пока каталог не отстал от кода:
 * новая серверная функция без пересборки каталога для помощника не существует.
 */
describe("каталог функций помощника", () => {
  it("совпадает с кодом (node scripts/assistant-catalog.ts)", () => {
    expect(readFileSync(OUT, "utf8")).toBe(render(process.cwd()));
  });

  it("каждая функция загружается и есть в своём модуле", async () => {
    const all = [...ADMIN_CATALOG, ...OPERATOR_CATALOG];
    expect(ADMIN_CATALOG.length).toBeGreaterThan(300);
    expect(OPERATOR_CATALOG.length).toBeGreaterThan(100);
    for (const file of new Set(all.map((e) => e.file)))
      expect(LOADERS[file]).toBeTypeOf("function");
    // Помощник ищет функцию по имени в каталоге своей области: там имя одно.
    for (const cat of [ADMIN_CATALOG, OPERATOR_CATALOG]) {
      const names = cat.map((e) => e.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("вход берётся из zod-схемы, описание — из JSDoc", () => {
    const save = ADMIN_CATALOG.find((e) => e.name === "shopAssistantAskFn")!;
    expect(save.method).toBe("POST");
    expect(save.doc).toMatch(/Реплика продавца/);
    expect(save.input).toMatch(/text: z\.string\(\)/);
    const state = ADMIN_CATALOG.find((e) => e.name === "shopAssistantStateFn")!;
    expect(state.method).toBe("GET");
    expect(state.input).toBe("");
  });
});
