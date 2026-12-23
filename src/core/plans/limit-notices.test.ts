import { describe, expect, it } from "vitest";
import { CONNECTION_PRICE, MONTHLY_PRICE, PLAN_LIMITS } from "./registry";
import { limitNotices, type PlanUsage } from "./tenant";

const usage = (receiptChecks: number, limits: PlanUsage["limits"]): PlanUsage => ({
  month: "2026-09",
  receiptChecks,
  limits,
});

describe("лимиты видны заранее", () => {
  const pro = PLAN_LIMITS.pro;

  it("до 80 % молчит", () => {
    const u = usage(Math.floor(pro.receiptChecks! * 0.79), pro);
    expect(limitNotices("flowers.pro", u)).toEqual([]);
  });

  it("с 80 % — мягкая подсказка, цена плана выше из реестра", () => {
    const u = usage(Math.ceil(pro.receiptChecks! * 0.8), pro);
    const [n] = limitNotices("flowers.pro", u);
    expect(n).toMatchObject({ key: "receiptChecks", limit: pro.receiptChecks, level: "near" });
    expect(n!.percent).toBe(80);
    expect(n!.next).toEqual({
      tier: "business",
      monthly: MONTHLY_PRICE.business,
      connection: CONNECTION_PRICE.business,
    });
  });

  it("на лимите — уровень over, полоска не выше 100 %", () => {
    const out = limitNotices("flowers.pro", usage(pro.receiptChecks! + 50, pro));
    expect(out.map((n) => [n.key, n.level, n.percent])).toEqual([["receiptChecks", "over", 100]]);
  });

  it("Business со своим лимитом — плана выше нет; без лимита и без плана — ничего", () => {
    const [n] = limitNotices("flowers.business", usage(500, { receiptChecks: 500 }));
    expect(n!.next).toBeNull();
    expect(limitNotices("flowers.business", usage(9999, PLAN_LIMITS.business))).toEqual([]);
    expect(limitNotices(null, usage(9999, pro))).toEqual([]);
    expect(limitNotices("custom", usage(9999, null))).toEqual([]);
  });

  it("лимит 0 (выключено намеренно) подсказку не даёт", () => {
    expect(limitNotices("flowers.pro", usage(5, { receiptChecks: 0 }))).toEqual([]);
  });
});
