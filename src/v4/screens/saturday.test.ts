import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildAdminNav, type NavShop } from "@/app/admin/nav-model";
import { OPERATOR_MENU } from "@/app/operator/menu";
import { MOVE_OFF } from "./console";

/**
 * Суббота 12 декабря: нового продукта нет. Прогон держит ворота недели.
 * Числа 226 в итоге нет. Флаг v4 не пишется. Крон v4 и превью не включаются.
 */
const shop: NavShop = {
  role: "owner",
  vertical: "courses",
  modules: { courses: true, coupons: true },
  platform: "v4",
  sells: true,
  ticketsOpen: 0,
  homeworkWaiting: 0,
  undelivered: 0,
};

describe("ворота 12 декабря", () => {
  it("семь разделов продавца и шесть разделов пульта", () => {
    expect(buildAdminNav(shop).groups.map((g) => g.id)).toEqual([
      "v4-today",
      "v4-talks",
      "v4-orders",
      "v4-catalog",
      "v4-buyers",
      "v4-growth",
      "v4-settings",
    ]);
    expect(OPERATOR_MENU.map((g) => g.title)).toEqual([
      "Пульт",
      "Магазины",
      "Переезд",
      "Деньги платформы",
      "Поддержка и продажи",
      "Маркет",
    ]);
    expect(MOVE_OFF).toContain("Перевод выключен");
    expect(readFileSync("src/routes/operator._authed.v4-move.tsx", "utf8")).not.toContain(
      "setServedBy",
    );
  });

  it("экзамен держит пол 131 из 163 и не целится в 226", () => {
    const exam = readFileSync("tests/dialogs/v4-exam.test.ts", "utf8");
    expect(exam).toContain("const PASSED_FLOOR = 131");
    expect(exam).toContain("PASSED_FLOOR + 32");
    expect(exam).toContain("Числа 226 в итоге нет");
    expect(exam).toContain('result === "не сдал"');
  });

  it("файлы 001–072 на месте, крон v4 и превью выключены, баллы только прибавляются", () => {
    const files = readdirSync("migrations/v4").filter(
      (f) => f.endsWith(".sql") && !f.endsWith(".down.sql"),
    );
    for (let n = 1; n <= 77; n += 1) {
      const prefix = String(n).padStart(3, "0");
      expect(files.some((f) => f.startsWith(`${prefix}-`))).toBe(true);
    }
    const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      git: { deploymentEnabled: Record<string, boolean> };
      crons?: { path: string }[];
    };
    expect(vercel.git.deploymentEnabled.v4).toBe(false);
    expect(vercel.git.deploymentEnabled["**"]).toBe(false);
    expect((vercel.crons ?? []).some((c) => c.path === "/api/v4/cron/tick")).toBe(true);
    // Баллы — только прибавкой в книге баллов v4 при оплате (record_payment, 024);
    // public v4 не пишет (2.13).
    const pay = readFileSync("migrations/v4/024-platform.sql", "utf8");
    expect(pay).toMatch(/insert into v4\.points[\s\S]*'earn'/);
    expect(readFileSync("src/v4/seller/milestone.ts", "utf8")).not.toMatch(/update public\./i);
    const parked = readFileSync("src/v4/agent/model.ts", "utf8");
    expect(parked).toContain("v4:live_model_parked");
  });

  it("итог 13 декабря не выбирает магазин и не называет 226 сданным", () => {
    const close = readFileSync("docs/v4-close-2026-12-13.md", "utf8");
    expect(close).toContain("Магазин не выбран");
    expect(close).toContain("Mini App — да или нет");
    expect(close).not.toContain("сданы 226");
    expect(close).toContain("В `master` не влито");
  });
});
