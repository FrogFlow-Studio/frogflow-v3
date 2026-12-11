import { describe, expect, it } from "vitest";
import type { Funnel } from "./funnel";
import { matchFunnel } from "./funnel-start";

/**
 * Разбор 15.3: слово воронки сравнивалось со всей фразой — «хочу прайс» не
 * включал воронку «прайс». Теперь слово целиком среди слов короткой фразы;
 * длинный вопрос и похожее слово («прайсы») воронку не включают.
 */
const f = (id: string, value: string): Funnel => ({
  id,
  name: id,
  triggerKind: "keyword",
  triggerValue: value,
  rev: 1,
  steps: [],
});
const all = [f("price", "Прайс"), f("price-full", "полный прайс"), f("sale", "скидка")];
const hit = (text: string) => matchFunnel(all, "keyword", text)?.id ?? null;

describe("слово воронки во фразе (15.3)", () => {
  it("точное слово и слово в короткой фразе", () => {
    expect(hit("прайс")).toBe("price");
    expect(hit("Хочу прайс!")).toBe("price");
    expect(hit("пришлите, пожалуйста, полный прайс")).toBe("price-full");
    expect(hit("скидка?")).toBe("sale");
  });

  it("похожее слово, длинный вопрос и пустое — мимо", () => {
    expect(hit("прайсы")).toBeNull();
    expect(hit("подскажите а где можно посмотреть ваш прайс на доставку в Алматы")).toBeNull();
    expect(hit("")).toBeNull();
    expect(hit("привет")).toBeNull();
  });
});
