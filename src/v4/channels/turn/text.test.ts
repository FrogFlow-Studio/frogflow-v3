import { describe, expect, it } from "vitest";
import { TEXT_STEPS } from "./text";

describe("порядок разбора слов покупателя (8.9)", () => {
  it("шаги идут в записанном порядке, последний всегда отвечает", () => {
    expect(TEXT_STEPS.map(([name]) => name)).toEqual([
      "handoff",
      "automation",
      "choice",
      "checkout_text",
      "checkout_date",
      "birthday",
      "opt_out",
      "seller_talking",
      "checkout_lang",
      "human",
      "catalog",
      "lessons",
      "lives",
      "quiz",
      "reorder",
      "invite",
      "tag",
      "promo_code",
      "promo_word",
      "paid_report",
      "funnel",
      "cart",
      "search",
      "gift",
      "agent",
      "list_hint",
      "seller_case",
    ]);
  });

  it("имена шагов не повторяются", () => {
    const names = TEXT_STEPS.map(([name]) => name);
    expect(new Set(names).size).toBe(names.length);
  });
});
