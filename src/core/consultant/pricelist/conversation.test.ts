import { describe, expect, it } from "vitest";
import { asksKnown, factsFrom, isSaleStage, nextStage, stageNote, withFacts } from "./conversation";
import { draftProblems } from "./draft-check";

describe("factsFrom: размер, цвет и город из слов покупателя", () => {
  it.each([
    ["Нужен комплект 160х200", { size: "160x200" }],
    ["200 на 220 есть?", { size: "200x220" }],
    ["200/220", { size: "200x220" }],
    ["евро размер", { size: "евро" }],
    ["двуспальный, серый", { size: "двуспальный", color: "серый" }],
    ["Мы из Костаная", { city: "Костанай", country: "Казахстан" }],
    ["доставка в Алматы", { city: "Алматы", country: "Казахстан" }],
    ["white please", { color: "white" }],
  ])("«%s»", (text, facts) => expect(factsFrom(text)).toEqual(facts));

  it("отрицание и число без размера — не факт", () => {
    expect(factsFrom("только не белый")).toEqual({});
    expect(factsFrom("2 штуки")).toEqual({});
    expect(factsFrom("семейный комплект").city).toBeUndefined();
  });

  it("российский город — страна Россия", () => {
    expect(factsFrom("а в Москву доставите?")).toMatchObject({ country: "Россия" });
  });
});

describe("withFacts: только в пустые поля", () => {
  it("город, сказанный раньше, не перезаписывается", () => {
    expect(withFacts({ city: "Астана" }, { city: "Алматы", color: "белый" })).toEqual({
      city: "Астана",
      color: "белый",
    });
  });
  it("нечего добавить — тот же профиль", () => {
    const p = { size: "160x200" };
    expect(withFacts(p, { size: "160x200" })).toBe(p);
    expect(withFacts(undefined, {})).toBeUndefined();
  });
});

describe("стадия продажи", () => {
  it("цена в ответе — показали варианты", () => {
    expect(
      nextStage(undefined, { intent: "price" }, { handoff: false, reply: "Есть — 9 000 ₸." }),
    ).toBe("offered");
  });
  it("передача — у менеджера, прощание — закончен, заказ — готов купить", () => {
    expect(nextStage("offered", { intent: "other" }, { handoff: true, reply: "" })).toBe(
      "with_manager",
    );
    expect(nextStage("offered", { intent: "signoff" }, { handoff: false, reply: "Пишите." })).toBe(
      "closed",
    );
    expect(nextStage("offered", { intent: "buy" }, { handoff: false, reply: "Хорошо" })).toBe(
      "ready",
    );
  });
  it("вопрос без цены — стадия не сбрасывается; после прощания — заново выясняем", () => {
    expect(
      nextStage("offered", { intent: "other" }, { handoff: false, reply: "Да, мягкое." }),
    ).toBe("offered");
    expect(nextStage("closed", { intent: "other" }, { handoff: false, reply: "Да." })).toBe(
      "exploring",
    );
  });
  it("пометка — только для показанных вариантов и менеджера", () => {
    expect(stageNote("offered")).toContain("уже показали варианты");
    expect(stageNote("exploring")).toBeNull();
    expect(stageNote(undefined)).toBeNull();
  });
  it("чужое значение в состоянии — не стадия", () => {
    expect(isSaleStage("offered")).toBe(true);
    expect(isSaleStage("whatever")).toBe(false);
    expect(isSaleStage(3)).toBe(false);
  });
});

describe("asksKnown и проверка черновика", () => {
  it("переспрос размера при известном — проблема черновика", () => {
    expect(asksKnown("Какой размер нужен?", { size: "160x200" })).toEqual(["размер — 160x200"]);
    const problems = draftProblems("Какой размер нужен?", [], { known: { size: "160x200" } });
    expect(problems.map((p) => p.kind)).toContain("asks_known");
  });
  it("не вопрос, не известно, другой вопрос — не переспрос", () => {
    expect(asksKnown("Размер 160x200 есть.", { size: "160x200" })).toEqual([]);
    expect(asksKnown("Какой размер нужен?", {})).toEqual([]);
    expect(asksKnown("Какой цвет нужен?", { size: "160x200" })).toEqual([]);
    expect(asksKnown("Какой цвет нужен?", undefined)).toEqual([]);
  });
});

describe("найдено проверкой кода 19.12", () => {
  it("дата и чужое слово — не факт", () => {
    expect(factsFrom("Доставите к 20/12?").size).toBeUndefined();
    expect(factsFrom("Курьер застанет дома?").city).toBeUndefined();
    expect(factsFrom("В Астану доставите?").city).toBe("Астана");
  });
  it("новый размер под другую вещь заменяет старый, город — нет", () => {
    expect(
      withFacts({ size: "160x200", city: "Астана" }, { size: "50x100", city: "Алматы" }),
    ).toEqual({ size: "50x100", city: "Астана" });
  });
  it("переспросом считается только свежий факт", async () => {
    const { recentFacts } = await import("./conversation");
    const old = [
      { role: "customer", text: "Комплект 160х200" },
      { role: "assistant", text: "Есть" },
      { role: "customer", text: "а" },
      { role: "customer", text: "б" },
      { role: "customer", text: "в" },
      { role: "customer", text: "г" },
    ];
    expect(recentFacts(old, "А полотенца?")?.size).toBeUndefined();
    expect(recentFacts(old.slice(0, 2), "А полотенца?")?.size).toBe("160x200");
  });
  it("готов купить — без пометки стадии: сигнал покупки широкий", () => {
    expect(stageNote("ready")).toBeNull();
  });
});
