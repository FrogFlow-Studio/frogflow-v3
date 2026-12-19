import { describe, expect, it } from "vitest";
import { callUsd } from "../engine.server";
import {
  applyLabel,
  CLASSIFY_MODEL,
  classifyRequest,
  disputedSignals,
  parseLabel,
} from "./classify";
import { planTurn } from "./policy";

const disputed = (t: string) => disputedSignals(t, planTurn(t));

describe("disputedSignals: когда спрашивать малую модель", () => {
  it.each([
    "Дорого конечно, но наверное возьму",
    "Сколько будет, если закажу два?",
    "Менеджер может посчитать доставку в Шымкент?",
    "Пришёл брак, хочу заказать замену",
  ])("«%s» — спор", (t) => expect(disputed(t).length).toBeGreaterThanOrEqual(2));

  it.each([
    "Сколько стоит банное полотенце?",
    "Беру",
    "Ок, подумаю",
    "Консультант",
    "🔥",
    "Оптом сколько стоит?",
  ])("«%s» — не спор, малая модель не нужна", (t) => expect(disputed(t)).toEqual([]));
});

describe("classifyRequest и parseLabel", () => {
  it("запрос короткий, на малую модель, с репликой бота", () => {
    const req = classifyRequest("Дорого, но возьму", "Uchino — 9 000 ₸.");
    expect(req.model).toBe(CLASSIFY_MODEL);
    expect(req.max_tokens).toBeLessThanOrEqual(10);
    expect(req.messages[0]!.content).toContain("Бот перед этим написал: «Uchino — 9 000 ₸.»");
  });
  it("ответ не из списка — нет метки", () => {
    expect(parseLabel(" Buy.")).toBe("buy");
    expect(parseLabel("objection\n")).toBe("objection");
    expect(parseLabel("не знаю")).toBeNull();
    expect(parseLabel("purchase")).toBeNull();
  });
});

describe("applyLabel", () => {
  const plan = planTurn("Дорого, но возьму");
  it("купить меняет план, сомнение — только карточку", () => {
    expect(applyLabel(plan, "buy").plan.intent).toBe("buy");
    expect(applyLabel(plan, "objection")).toMatchObject({
      plan: { intent: "other" },
      playbook: "expensive",
    });
    expect(applyLabel(plan, "signoff").plan).toMatchObject({ intent: "signoff", noQuestion: true });
  });
  it("нет метки или «человек» в споре — план как был", () => {
    expect(applyLabel(plan, null).plan).toBe(plan);
    expect(applyLabel(plan, "human").plan).toBe(plan);
  });
});

describe("цена вызова малой модели", () => {
  it("Haiku 5.5 на коротком запросе дешевле основной модели", () => {
    const usage = { input_tokens: 300, output_tokens: 2 };
    expect(callUsd(CLASSIFY_MODEL, usage)).toBeLessThan(callUsd("claude-sonnet-5", usage) / 5);
    expect(callUsd(CLASSIFY_MODEL, usage)).toBeLessThan(0.001);
  });
});
