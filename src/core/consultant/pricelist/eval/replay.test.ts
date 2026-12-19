import { describe, expect, it } from "vitest";
import {
  checkReplay,
  parseReplayCases,
  recordedReply,
  replayMemory,
  replayRecent,
  replayReport,
  replayText,
  summarizeReplay,
  type ReplayCase,
} from "./replay";

const base: ReplayCase = { id: "c1", cat: "other", h: null, t: "Привет", a: "", k: "reply", x: [] };

const failed = (c: ReplayCase, text: string, handoff = false) =>
  checkReplay(c, { text, handoff }).fails.map((f) => f.check);

describe("проверки хода из настоящей переписки", () => {
  it("общие правила: не больше одного вопроса и без «Сейчас не могу ответить»", () => {
    expect(failed(base, "Какой размер? Какой цвет?")).toEqual(["один вопрос"]);
    expect(failed(base, "Сейчас не могу ответить — передаю вопрос менеджеру.")).toEqual([
      "без тупика",
    ]);
    expect(failed(base, "Какой размер вам нужен?")).toEqual([]);
  });

  it("посреди разговора не здоровается и не повторяет прошлый ответ", () => {
    const c: ReplayCase = { ...base, h: [["Евро", "Есть от 120 000 ₸. Какой цвет?"]], t: "😍" };
    expect(failed(c, "Здравствуйте. Я виртуальный консультант BOVI.")).toEqual([
      "без повторного приветствия",
    ]);
    expect(failed(c, "Есть от 120 000 ₸.  Какой цвет?")).toEqual(["не повтор"]);
    // Пустой ответ бота в истории — отвечал менеджер: приветствие не повтор.
    const manager: ReplayCase = { ...base, h: [["2 больших", ""]] };
    expect(failed(manager, "Здравствуйте. Да, отправляем.")).toEqual([]);
  });

  it("после «спасибо, подумаю» — без вопроса, даже без разметки", () => {
    const c: ReplayCase = { ...base, t: "Спасибо, подумаю." };
    expect(failed(c, "Если понадобится что-то ещё - пишите.")).toEqual([]);
    expect(failed(c, "Может, показать подешевле?")).toEqual(["без вопроса после прощания"]);
    // «Дорого» — не прощание: предложить подешевле с вопросом можно.
    expect(failed({ ...base, t: "Дороговато" }, "Есть подешевле, показать?")).toEqual([]);
  });

  it("размеченные ожидания: менеджеру, цена, рубли, коротко, без нажима", () => {
    const buy: ReplayCase = { ...base, t: "Куда оплатить?", x: ["handoff"] };
    expect(failed(buy, "Передаю менеджеру.", true)).toEqual([]);
    expect(failed(buy, "Какой размер?")).toEqual(["менеджеру"]);

    const rub: ReplayCase = { ...base, t: "А в рублях?", x: ["price", "rubles"] };
    expect(failed(rub, "200х220 - 28 195 ₽.")).toEqual([]);
    expect(failed(rub, "200х220 - 120 000 ₸.")).toEqual(["рубли"]);
    expect(failed(rub, "Подскажите размер.")).toEqual(["цена", "рубли"]);

    const emoji: ReplayCase = { ...base, t: "🔥", x: ["short"] };
    expect(failed(emoji, "Спасибо! Что понравилось?")).toEqual([]);
    expect(failed(emoji, "x".repeat(201))).toEqual(["коротко"]);

    const later: ReplayCase = { ...base, t: "пока не готова", x: ["noOrderPush"] };
    expect(failed(later, "Если будут вопросы по оформлению заказа - пишите.")).toEqual([
      "без нажима",
    ]);
    const deal: ReplayCase = { ...base, t: "Предлагаем сотрудничество", x: ["noRefuseDeal"] };
    expect(failed(deal, "Ваше предложение сейчас не рассматриваем.")).toEqual(["не отказывает"]);
  });

  it("записанный ответ: передача менеджеру — по виду ответа", () => {
    expect(recordedReply({ ...base, a: "Передаю", k: "handoff:purchase" })).toEqual({
      text: "Передаю",
      handoff: true,
    });
    expect(recordedReply({ ...base, a: "Да", k: "clarify" }).handoff).toBe(false);
  });
});

describe("набор и отчёт", () => {
  it("разбирает файл набора и отбрасывает ходы без текста", () => {
    const cases = parseReplayCases({
      about: "…",
      cases: [{ id: "a", cat: "price", h: [["Цена?", ""]], t: "Сколько?", a: "", k: "reply" }],
    });
    expect(cases[0]).toMatchObject({ id: "a", cat: "price", x: [] });
    expect(() => parseReplayCases({ cases: [{ id: "b" }] })).toThrow(/ход 0/);
    expect(() => parseReplayCases({})).toThrow(/нет списка/);
  });

  it("история для движка: пустые ответы бота не попадают в recent", () => {
    const c: ReplayCase = {
      ...base,
      h: [
        ["Евро", ""],
        ["Белый", "Есть LUXOR"],
      ],
    };
    expect(replayRecent(c)).toEqual([
      { role: "customer", text: "Евро" },
      { role: "customer", text: "Белый" },
      { role: "assistant", text: "Есть LUXOR" },
    ]);
  });

  it("сводка считает ходы по видам и провалы по проверкам", () => {
    const cases: ReplayCase[] = [
      { ...base, id: "1", cat: "price", x: ["price"] },
      { ...base, id: "2", cat: "price", x: ["price"] },
      { ...base, id: "3", cat: "signoff", t: "Спасибо", x: ["noQuestion"] },
    ];
    const results = [
      checkReplay(cases[0]!, { text: "Матрас - 830 000 ₸.", handoff: false }),
      checkReplay(cases[1]!, { text: "Какой товар?", handoff: false }),
      checkReplay(cases[2]!, { text: "Пожалуйста.", handoff: false }),
    ];
    const s = summarizeReplay(results);
    expect(s).toMatchObject({ cases: 3, passed: 2 });
    expect(s.byCat.price).toEqual({ cases: 2, passed: 1 });
    expect(s.byCheck["цена"]).toEqual({ total: 2, failed: 1 });
    const report = replayReport("Записанные ответы", results);
    expect(report).toContain("Ходов прошло: 2 из 3 (67%)");
    expect(report).toContain("- 2 (price): цена — нет ни одной цены");
  });
});

describe("ход как в проде (живой прогон 19.12)", () => {
  it("вложение из выгрузки — как вложение без ссылки из Zernio", () => {
    expect(replayText("[вложение: share]")).toBe("[вложение без ссылки]");
    expect(replayText("[вложение: image, image] Такие есть?")).toBe(
      "[вложение без ссылки] Такие есть?",
    );
    expect(replayRecent({ ...base, h: [["[вложение: image]", ""]] }).map((t) => t.text)).toEqual([
      "[вложение без ссылки]",
    ]);
  });

  it("выбор рублей — из слов покупателя, иначе из рублей в записанных ответах", () => {
    expect(replayMemory({ ...base, h: [["Можно цену в рублях?", "1 800 ₽"]] }).rub).toBe(true);
    expect(replayMemory({ ...base, h: [["Полотенца", "Uchino 50х100 - 1 800 ₽"]] }).rub).toBe(true);
    expect(replayMemory({ ...base, h: [["Полотенца", "Uchino 50х100 - 9 000 ₸"]] }).rub).toBe(
      undefined,
    );
    expect(
      replayMemory({
        ...base,
        h: [
          ["Цены в рублях", "1 800 ₽"],
          ["А в тенге?", "9 000 ₸"],
        ],
      }).rub,
    ).toBe(false);
  });

  it("факты о покупателе из прошлых сообщений", () => {
    expect(replayMemory({ ...base, h: [["Нужен комплект 200х220, белый", ""]] }).profile).toEqual(
      expect.objectContaining({ size: expect.stringContaining("200") }),
    );
  });
});
