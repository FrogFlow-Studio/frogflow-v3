import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { v4NotReady } from "./db";

describe("схема v4 не готова — сбой, а не пустота", () => {
  it("закрытая схема и отсутствующая функция — оба «v4 не подключён»", () => {
    expect(v4NotReady(new Error("The schema must be one of the following: public"))).toBe(true);
    expect(v4NotReady(new Error("PGRST106"))).toBe(true);
    expect(v4NotReady(new Error("v4.product_links: PGRST202 Could not find the function"))).toBe(
      true,
    );
    expect(v4NotReady(new Error("duplicate key value"))).toBe(false);
    expect(v4NotReady("PGRST202")).toBe(false);
  });

  it("ход магазина и кабинет не глушат отсутствующую функцию пустым ответом", () => {
    for (const f of ["src/v4/channels/shop-turn.ts", "src/v4/cabinet/cabinet.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/PGRST202|Could not find the function/);
    }
    const dispatch = readFileSync("src/v4/channels/dispatch.server.ts", "utf8");
    expect(dispatch).toContain("const SCHEMA = V4_NOT_READY;");
  });
});
