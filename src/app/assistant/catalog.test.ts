import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hintOf, OUT, render, routePath } from "../../../scripts/assistant-catalog";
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

  it("у каждой функции есть описание: JSDoc или подсказка из кода", () => {
    const bare = [...ADMIN_CATALOG, ...OPERATOR_CATALOG].filter((e) => !e.doc && !e.hint);
    expect(bare.map((e) => `${e.file}:${e.name}`)).toEqual([]);
  });

  it("подсказка: страница, модуль и роль гварда, что зовёт", () => {
    const save = ADMIN_CATALOG.find((e) => e.name === "savePromoCodeFn")!;
    expect(save.hint).toMatch(/Страница: \/admin\/discounts «Скидки»/);
    expect(save.hint).toMatch(/Модуль coupons, роль manager/);
    expect(routePath("admin._authed.clients.$id.tsx")).toBe("/admin/clients/$id");
    expect(routePath("operator._authed.index.tsx")).toBe("/operator");
    const body = `const ctx = await requireAdminRole("owner");
      const { a, b: c } = await import("@/core/x/y.server");
      return (await import("./z.server")).run(ctx);
      return (await server()).go(ctx);`;
    expect(hintOf(body, [], "app/admin", new Map([["server", "./s.server"]]))).toBe(
      "Роль owner. Зовёт core/x/y.server (a, b); app/admin/z.server (run); app/admin/s.server (go)",
    );
  });
});
