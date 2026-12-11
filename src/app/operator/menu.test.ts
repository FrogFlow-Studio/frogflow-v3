import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OPERATOR_MENU, operatorMenuItems } from "./menu";

describe("меню оператора", () => {
  it("группы отражают рабочие задачи оператора", () => {
    expect(OPERATOR_MENU.map((g) => g.title)).toEqual([
      "Пульт",
      "Магазины",
      "Переезд",
      "Деньги платформы",
      "Поддержка и продажи",
      "Маркет",
    ]);
  });

  it("каждый раздел оператора есть в меню ровно один раз", () => {
    const tos = operatorMenuItems().map((i) => i.to);
    expect(new Set(tos).size).toBe(tos.length);
    for (const to of [
      "/operator",
      "/operator/clients",
      "/operator/clients/new",
      "/operator/revenue",
      "/operator/partners",
      "/operator/leads",
      "/operator/broadcast",
      "/operator/v4-move",
      "/operator/log",
      "/operator/crons",
      "/operator/v4-attention",
      "/operator/settings",
      "/operator/requests",
    ]) {
      expect(tos).toContain(to);
    }
  });

  it("каждая страница оператора v4 есть в меню (разбор 22.1, 22.6)", () => {
    const tos = new Set<string>(operatorMenuItems().map((i) => i.to));
    const pages = readdirSync("src/routes")
      .filter((f) => /^operator\._authed\.v4-[\w-]+\.tsx$/.test(f))
      .map((f) => `/operator/${f.replace(/^operator\._authed\./, "").replace(/\.tsx$/, "")}`);
    expect(pages.length).toBeGreaterThan(3);
    expect(pages.filter((p) => !tos.has(p))).toEqual([]);
  });

  it("у каждой рабочей области есть доступные разделы", () => {
    for (const g of OPERATOR_MENU) expect(g.items.length).toBeGreaterThan(0);
  });
});
