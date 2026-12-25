import { describe, expect, it } from "vitest";
import type { BotSpec } from "@/core/builder/spec";
import { simChat } from "./sim";

function spec(): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Тип кожи", languages: ["ru", "kk"], defaultLanguage: "ru" },
    tables: {
      leads: { label: { ru: "Заявки", kk: "Өтінімдер" }, fields: {} },
    },
    start: "quiz",
    steps: {
      quiz: {
        type: "block",
        block: "quiz.run",
        params: {
          table: "leads",
          questions: [
            {
              text: { ru: "Кожа к обеду блестит?", kk: "Түсте тері жылтырай ма?" },
              options: [
                { text: { ru: "Да", kk: "Иә" }, score: 2 },
                { text: { ru: "Нет", kk: "Жоқ" }, score: 0 },
              ],
            },
            {
              text: { ru: "Есть шелушения?", kk: "Қабыршақтану бар ма?" },
              options: [
                { text: { ru: "Часто", kk: "Жиі" }, score: 0 },
                { text: { ru: "Редко", kk: "Сирек" }, score: 1 },
              ],
            },
          ],
          results: [
            { min: 0, key: "dry", text: { ru: "Сухая", kk: "Құрғақ" } },
            { min: 2, key: "oily", text: { ru: "Жирная", kk: "Майлы" } },
          ],
        },
        next: "result",
        onFail: "closed",
      },
      result: {
        type: "end",
        text: {
          ru: "Ваш тип: {quiz.result_text} ({quiz.score}/{quiz.max})",
          kk: "Сіздің түріңіз: {quiz.result_text}",
        },
      },
      closed: { type: "end", text: { ru: "Позже.", kk: "Кейін." } },
    },
  };
}

describe("блок квиза quiz.run", () => {
  it("вопросы по очереди, итог по баллам, строка в таблице", async () => {
    const chat = simChat(spec());
    const q1 = await chat.command("start");
    expect(q1[0]?.text).toBe("Вопрос 1/2\nКожа к обеду блестит?");
    expect(q1[0]?.buttons?.map((b) => b.text)).toEqual(["Да", "Нет"]);
    const q2 = await chat.press("Да");
    expect(q2[0]?.text).toBe("Вопрос 2/2\nЕсть шелушения?");
    const end = await chat.press("Редко");
    expect(end.map((m) => m.text)).toEqual(["Ваш тип: Жирная (3/3)"]);
    const rows = await chat.store.listRows("leads");
    expect(rows).toEqual([
      { score: 3, max: 3, result: "oily", result_text: "Жирная", answers: "0,1", chat_id: "1001" },
    ]);
  });

  it("низкий балл даёт другой итог, казахский язык", async () => {
    const chat = simChat(spec(), { languageCode: "kk" });
    const q1 = await chat.command("start");
    expect(q1[0]?.text).toBe("Сұрақ 1/2\nТүсте тері жылтырай ма?");
    await chat.press("Жоқ");
    const end = await chat.press("Жиі");
    expect(end.map((m) => m.text)).toEqual(["Сіздің түріңіз: Құрғақ"]);
  });

  it("нажатие кнопки старого вопроса ничего не меняет", async () => {
    const chat = simChat(spec());
    const q1 = await chat.command("start");
    const oldYes = q1[0]!.buttons![0]!.data!;
    await chat.press("Нет");
    expect(await chat.pressData(oldYes)).toEqual([]);
    const end = await chat.press("Редко");
    expect(end.map((m) => m.text)).toEqual(["Ваш тип: Сухая (1/3)"]);
    expect(await chat.store.listRows("leads")).toHaveLength(1);
  });

  it("текст вместо кнопки — подсказка, вопрос остаётся", async () => {
    const chat = simChat(spec());
    await chat.command("start");
    expect((await chat.send("да")).map((m) => m.text)).toEqual([
      "Пожалуйста, выберите ответ кнопкой.",
    ]);
    const q2 = await chat.press("Да");
    expect(q2[0]?.text).toBe("Вопрос 2/2\nЕсть шелушения?");
  });

  it("/start посреди квиза начинает заново", async () => {
    const chat = simChat(spec());
    await chat.command("start");
    await chat.press("Да");
    const again = await chat.command("start");
    expect(again[0]?.text).toBe("Вопрос 1/2\nКожа к обеду блестит?");
    await chat.press("Нет");
    const end = await chat.press("Часто");
    expect(end.map((m) => m.text)).toEqual(["Ваш тип: Сухая (0/3)"]);
  });

  it("квиз без вопросов уходит в onFail", async () => {
    const s = spec();
    const step = s.steps.quiz;
    if (step?.type === "block") step.params = { questions: [] };
    const chat = simChat(s);
    expect((await chat.command("start")).map((m) => m.text)).toEqual([
      "Квиз пока не готов.",
      "Позже.",
    ]);
  });
});
