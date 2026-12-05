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

  it("у каждой рабочей области есть доступные разделы", () => {
    for (const g of OPERATOR_MENU) expect(g.items.length).toBeGreaterThan(0);
  });
});
