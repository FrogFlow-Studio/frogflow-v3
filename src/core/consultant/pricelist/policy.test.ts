import { describe, expect, it } from "vitest";
import { customerClosed, customerSignedOff } from "./customer-signals";
import { asksForHuman, onlyReaction, planNote, planTurn } from "./policy";

describe("asksForHuman: просьба позвать живого человека", () => {
  it.each([
    "Консультант",
    "консультант!",
    "Живой консультант, пожалуйста",
    "позовите менеджера",
    "Можно с менеджером поговорить?",
    "здравствуйте, оператора можно",
    "Кеңесші керек",
    "Менеджермен сөйлескім келеді",
    "Can I talk to a manager?",
    "real person please",
    "Menejer bilan gaplashmoqchiman",
    "Maslahatchi kerak",
  ])("«%s» — да", (t) => expect(asksForHuman(t)).toBe(true));

  it.each([
    "консультант сказал, что есть 160?",
    "Консультант, а цена полотенца?",
    "на 2 человека комплект",
    "менеджер ответил?",
    "Здравствуйте",
    "",
    "Мне нужен комплект и консультант по размеру одеяла, чтобы подобрать",
  ])("«%s» — нет", (t) => expect(asksForHuman(t)).toBe(false));
});

describe("onlyReaction", () => {
  it("смайлик и «+» — реакция, слово — нет", () => {
    expect(onlyReaction("🔥😍")).toBe(true);
    expect(onlyReaction("+")).toBe(true);
    expect(onlyReaction("класс 🔥")).toBe(false);
    expect(onlyReaction("2")).toBe(false);
  });
});

describe("planTurn и planNote", () => {
  it("просьба человека — ход human, без пометки модели (модель не зовём)", () => {
    const plan = planTurn("Консультант");
    expect(plan.intent).toBe("human");
    expect(planNote(plan)).toBeNull();
  });

  it("прощание — одна фраза без вопроса", () => {
    const plan = planTurn("Ок, подумаю");
    expect(plan).toMatchObject({ intent: "signoff", noQuestion: true, short: true });
    expect(planNote(plan)).toContain("без вопроса");
  });

  it("цена — сначала цена", () => {
    expect(planNote(planTurn("Цена корзин ?"))).toContain("Первой фразой — цена");
  });

  it("опт — менеджеру, а не «что и сколько»", () => {
    expect(planTurn("Нужно оптом для гостиницы").intent).toBe("wholesale");
    expect(planNote(planTurn("опт есть"))).toContain("wholesale");
  });

  it("заказ — оформлять, а не общие слова", () => {
    expect(planTurn("Хотим заказать").intent).toBe("buy");
  });

  it("смайлик — коротко и без списка", () => {
    const plan = planTurn("😍");
    expect(plan.short).toBe(true);
    expect(planNote(plan)).toContain("без списка товаров");
  });

  it("два вопроса бота подряд — третий не задаём", () => {
    const recent = [
      { role: "customer", text: "Здравствуйте" },
      { role: "bot", text: "Здравствуйте! Какой размер нужен?" },
      { role: "customer", text: "двуспальный" },
      { role: "bot", text: "Какой цвет смотрите?" },
    ];
    const plan = planTurn("не знаю", recent);
    expect(plan.noQuestion).toBe(true);
    expect(planNote(plan)).toContain("дважды подряд");
    expect(planTurn("не знаю", recent.slice(0, 2)).noQuestion).toBe(false);
  });

  it("обычный вопрос — без пометки", () => {
    expect(planNote(planTurn("А доставка в Астану есть?"))).toBeNull();
  });
});

describe("customerClosed: «не надо» с уточнением — не прощание", () => {
  it.each(["Мне не надо отдельно", "не нужно большое", "Не надо красный"])("«%s» — нет", (t) => {
    expect(customerClosed(t)).toBe(false);
    expect(customerSignedOff(t)).toBe(false);
  });
  it.each(["не надо, спасибо", "Не надо больше", "Нет, не надо отдельно", "не надо"])(
    "«%s» — да",
    (t) => expect(customerClosed(t)).toBe(true),
  );
});

describe("«не надо мне» — по-прежнему прощание (строгая проверка 19.12)", () => {
  it.each(["Не надо мне", "Не нужно нам", "не надо ещё", "Нет, не надо вообще"])("«%s»", (t) =>
    expect(customerClosed(t)).toBe(true),
  );
});

describe("«не нужно мне красное» — уточнение, а не прощание (повторная проверка 19.12)", () => {
  it.each(["не нужно мне красное", "не надо нам доставку, заберём сами"])("«%s»", (t) =>
    expect(customerClosed(t)).toBe(false),
  );
  it("«не надо мне, спасибо» — прощание", () =>
    expect(customerClosed("не надо мне, спасибо")).toBe(true));
});

describe("живой прогон 19.12: «для инфы» и «завтра с менеджером»", () => {
  it("просто сообщение — коротко и без вопроса, без адреса и часов", () => {
    const plan = planTurn("Для инфы ) как приедем в Алматы");
    expect(plan).toEqual({ intent: "info", noQuestion: true, short: true });
    expect(planNote(plan)).toContain("адрес, часы работы");
    expect(planTurn("Для инфы, сколько стоит 50х100?").intent).not.toBe("info");
    expect(planTurn("Для инфы: беру белый").intent).toBe("buy");
  });

  it.each(["Завтра с менеджером, пожалуй", "Тогда лучше менеджер", "давайте консультанта"])(
    "«%s» — просьба о человеке",
    (t) => expect(asksForHuman(t)).toBe(true),
  );
});
