import { describe, expect, it } from "vitest";
import { monoTable } from "@/core/builder/engine/blocks/table";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

const ru = (s: string) => ({ ru: s });

function spec(params: Record<string, unknown>): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Клуб", languages: ["ru"], defaultLanguage: "ru" },
    tables: {
      events: {
        label: ru("События"),
        fields: {
          name: { type: "text", label: ru("Событие") },
          day: { type: "text", label: ru("День") },
          price: { type: "money", label: ru("Цена") },
        },
        rows: [
          { name: "Джаз", day: "пт", price: 5000 },
          { name: "Техно", day: "сб", price: 7000 },
          { name: "Лекция", day: "вс", price: 0 },
        ],
      },
    },
    start: "show",
    steps: {
      show: {
        type: "block",
        block: "table.show",
        params: { table: "events", columns: ["name", "day", "price"], ...params },
        next: "bye",
      },
      bye: { type: "end" },
    },
  };
}

describe("таблица в сообщении table.show", () => {
  it("описание с таблицей проходит проверку", () => {
    expect(checkSpec(spec({}))).toMatchObject({ ok: true });
  });

  it("рисует ровные столбцы с подписями и сортировкой", async () => {
    const chat = simChat(
      spec({
        headers: [ru("Что"), ru("Когда"), ru("Цена")],
        sort: "price",
        desc: true,
        text: ru("Афиша"),
      }),
    );
    const [m] = await chat.command("start");
    expect(m?.text).toBe("Афиша");
    expect(m?.mono).toBe(
      [
        "Что     Когда  Цена",
        "──────  ─────  ────",
        "Техно   сб     7000",
        "Джаз    пт     5000",
        "Лекция  вс     0",
      ].join("\n"),
    );
    expect(m?.after).toBeUndefined();
  });

  it("не прячет строки молча: сколько не показано, пишет под таблицей", async () => {
    const [m] = await simChat(spec({ limit: 2 })).command("start");
    expect(m?.mono?.split("\n")).toHaveLength(4);
    expect(m?.after).toBe("И ещё 1.");
  });

  it("отбор по полю и только свои строки", async () => {
    const [where] = await simChat(spec({ where: { day: "сб" } })).command("start");
    expect(where?.mono).toContain("Техно");
    expect(where?.mono).not.toContain("Джаз");

    const store = new MemoryStore({
      events: [
        { name: "Моё", day: "пт", price: 1, chat_id: "a" },
        { name: "Чужое", day: "сб", price: 2, chat_id: "b" },
      ],
    });
    const [mine] = await simChat(spec({ mine: true }), { store, chatId: "a" }).command("start");
    expect(mine?.mono).toContain("Моё");
    expect(mine?.mono).not.toContain("Чужое");
    const [none] = await simChat(spec({ mine: true }), { store, chatId: "c" }).command("start");
    expect(none?.text).toBe("Пока пусто.");
  });

  it("длинная ячейка обрезается многоточием", async () => {
    const store = new MemoryStore({
      events: [{ name: "Очень длинное название вечера", day: "пт", price: 1 }],
    });
    const [m] = await simChat(spec({ columns: ["name"] }), { store }).command("start");
    expect(m?.mono?.split("\n")[2]).toBe("Очень длинное наз…");
    expect(monoTable(["a"], [["xx"]])).toBe("a\n──\nxx");
  });
});
