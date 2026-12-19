import { describe, expect, it } from "vitest";
import { asksForHuman, planTurn } from "./policy";
import { pickPlaybook } from "./playbooks";
import { factsFrom } from "./conversation";
import { disputedSignals } from "./classify";

/**
 * Правила хода, карточки и факты на четырёх языках магазина (проверка
 * готовности переделки консультанта, 19.12): ru, kk, en, uz.
 */
const intent = (t: string) => (asksForHuman(t) ? "human" : planTurn(t).intent);

describe("намерение хода на четырёх языках", () => {
  it.each([
    ["Менеджер шақырыңыз", "human"],
    ["Тірі адаммен сөйлескім келеді", "human"],
    ["Кеңесші бар ма?", "human"],
    ["Can I speak to a real person?", "human"],
    ["Operator kerak", "human"],
    ["Menejer bilan gaplashsam bo‘ladimi?", "human"],
    ["Позовите живого консультанта пожалуйста", "human"],
    ["Консультант сказал что есть 160?", "other"],
    ["Менеджер не деді?", "other"],
    ["the manager said it is in stock?", "other"],
    ["Жоқ, рахмет", "signoff"],
    ["Thanks, I'll think about it", "signoff"],
    ["Kerak emas, rahmat", "signoff"],
    ["Спасибо, а 160 есть?", "other"],
    ["Бағасы қанша?", "price"],
    ["How much is it?", "price"],
    ["Narxi qancha?", "price"],
    ["Тапсырыс беремін", "buy"],
    ["I want to order", "buy"],
    ["Buyurtma bermoqchiman", "buy"],
    ["Көтерме бағасы бар ма?", "wholesale"],
    ["Do you sell wholesale?", "wholesale"],
    ["Ulgurji narx bormi?", "wholesale"],
    ["😍", "reaction"],
  ])("«%s» → %s", (t, e) => expect(intent(t)).toBe(e));
});

describe("карточка сценария на четырёх языках", () => {
  it.each([
    ["Қымбат екен", "expensive"],
    ["too expensive", "expensive"],
    ["Qimmat ekan", "expensive"],
    ["Ойланамын", "think"],
    ["O‘ylab ko‘raman", "think"],
    ["Суреті бар ма?", "photo"],
    ["Do you have photos?", "photo"],
    ["Rasmi bormi?", "photo"],
    ["Жеткізу бар ма?", "delivery"],
    ["Do you deliver to Astana?", "delivery"],
    ["Yetkazib berish bormi?", "delivery"],
    ["Ақау шықты, қайтарғым келеді", "complaint"],
    ["The item arrived broken", "complaint"],
    ["Qaytarmoqchiman, buzilgan", "complaint"],
  ])("«%s» → %s", (t, e) => expect(pickPlaybook({ text: t, plan: planTurn(t) })).toBe(e));
});

describe("размер и спорный ход на четырёх языках", () => {
  it.each([
    ["160х200 керек", "160x200"],
    ["size 200x220", "200x220"],
    ["200x220 o‘lcham", "200x220"],
  ])("«%s» → %s", (t, e) => expect(factsFrom(t).size).toBe(e));

  it.each([
    "Дорого, но возьму",
    "Қымбат, бірақ аламын",
    "Expensive but I'll take it",
    "Qimmat, lekin olaman",
  ])("«%s» — спор покупки и сомнения", (t) =>
    expect(disputedSignals(t, planTurn(t)).sort()).toEqual(["buy", "objection"]),
  );
});
