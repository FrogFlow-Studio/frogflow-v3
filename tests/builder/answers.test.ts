import { describe, expect, it } from "vitest";
import { answersOf } from "@/core/builder/answers";
import type { BotSpec } from "@/core/builder/spec";
import { simChat } from "./sim";

/** Карточка клиента: ответы словами, как их видел сам клиент. */
const spec: BotSpec = {
  specVersion: 1,
  bot: { name: "Тест", languages: ["ru"], defaultLanguage: "ru" },
  tables: {},
  start: "name",
  steps: {
    name: { type: "ask", text: { ru: "Имя?" }, input: "text", saveAs: "name", next: "many" },
    many: {
      type: "ask",
      text: { ru: "Что подготовить?" },
      input: "many",
      saveAs: "kit",
      choices: [
        { value: "mat", text: { ru: "Коврик" } },
        { value: "tea", text: { ru: "Чай" } },
      ],
      next: "talk",
    },
    talk: { type: "handoff", text: { ru: "Сейчас ответим" } },
  },
};

describe("ответы клиента в карточке", () => {
  it("по порядку разговора и словами с кнопок, а не кодами", async () => {
    const chat = simChat(spec);
    await chat.command("start");
    await chat.send("Аля");
    await chat.press("Коврик");
    await chat.press("Чай");
    await chat.press("Готово");
    const { vars } = chat.store.conversations.get("1001")!;
    expect(answersOf(spec, vars, "ru")).toEqual([
      { about: expect.objectContaining({ ref: "name" }), text: "Аля" },
      { about: expect.objectContaining({ ref: "kit" }), text: "Коврик, Чай" },
    ]);
  });

  it("чего клиент не говорил, того в карточке нет", () => {
    expect(answersOf(spec, { _path: "name" }, "ru")).toEqual([]);
  });

  it("в записке о закреплённом клиенте видно, кто его ведёт", async () => {
    const chat = simChat({ ...spec, start: "talk" });
    await chat.command("start");
    expect(chat.outbox.ownerNotes.at(-1)).not.toContain("Ведёт");
    chat.store.conversations.get("1001")!.vars._to = "aliya";
    await chat.send("Вы тут?");
    expect(chat.outbox.ownerNotes.at(-1)).toContain("Ведёт: aliya");
  });
});
