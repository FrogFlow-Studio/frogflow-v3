import { describe, expect, it } from "vitest";
import type { BotSpec } from "@/core/builder/spec";
import { salonSpec } from "./salon";
import { createEngine } from "@/core/builder/engine";
import { MemoryOutbox, MemoryStore, simChat } from "./sim";

const texts = (ms: { text: string }[]) => ms.map((m) => m.text);

describe("разговор с ботом записи", () => {
  it("проходит запись целиком: заявка сохранена, владелец уведомлён", async () => {
    const chat = simChat(salonSpec());
    expect(texts(await chat.command("start"))).toEqual(["Здравствуйте! Записать вас?"]);
    expect(texts(await chat.press("Записаться"))).toEqual(["Выберите услугу"]);
    expect(texts(await chat.press("Маникюр"))).toEqual(["Как вас зовут?"]);
    expect(texts(await chat.send("Аля"))).toEqual(["Аля, ваш телефон?"]);
    expect(texts(await chat.send("8 701 123 45 67"))).toEqual(["Спасибо! Мы перезвоним."]);

    expect(await chat.store.listRows("requests")).toEqual([
      {
        id: expect.any(String),
        service: "Маникюр",
        name: "Аля",
        phone: "+77011234567",
        chat_id: "1001",
      },
    ]);
    expect(chat.outbox.ownerNotes).toEqual(["Новая заявка: Маникюр, Аля, +77011234567"]);
  });

  it("говорит по-казахски, если у пользователя казахский Telegram", async () => {
    const chat = simChat(salonSpec(), { languageCode: "kk" });
    expect(texts(await chat.command("start"))).toEqual(["Сәлеметсіз бе! Жазайын ба?"]);
    expect(texts(await chat.press("Жазылу"))).toEqual(["Қызметті таңдаңыз"]);
  });

  it("неизвестный язык Telegram → язык бота по умолчанию", async () => {
    const chat = simChat(salonSpec(), { languageCode: "de" });
    expect(texts(await chat.command("start"))).toEqual(["Здравствуйте! Записать вас?"]);
  });

  it("неверный телефон: переспрашивает и не идёт дальше", async () => {
    const chat = simChat(salonSpec());
    await chat.command("start");
    await chat.press("Записаться");
    await chat.press("Стрижка");
    await chat.send("Аля");
    expect(texts(await chat.send("позвоните мне"))[0]).toContain("Не похоже на номер телефона");
    expect(await chat.store.listRows("requests")).toEqual([]);
    expect(texts(await chat.send("+7 701 000 00 00"))).toEqual(["Спасибо! Мы перезвоним."]);
  });

  it("текст вместо кнопки: просит нажать кнопку", async () => {
    const chat = simChat(salonSpec());
    await chat.command("start");
    await chat.press("Записаться");
    expect(texts(await chat.send("маникюр"))).toEqual([
      "Пожалуйста, выберите вариант кнопкой ниже.",
    ]);
  });

  it("первое сообщение без /start запускает бота", async () => {
    const chat = simChat(salonSpec());
    expect(texts(await chat.send("здравствуйте"))).toEqual(["Здравствуйте! Записать вас?"]);
  });

  it("передача администратору: бот молчит, сообщения уходят владельцу, /start возвращает бота", async () => {
    const chat = simChat(salonSpec());
    await chat.command("start");
    expect(texts(await chat.press("Связаться с администратором"))).toEqual([
      "Сейчас подключится администратор.",
    ]);
    expect(await chat.send("у меня вопрос по цене")).toEqual([]);
    expect(chat.outbox.ownerNotes).toEqual([
      "Клиент 1001 просит администратора",
      "Сообщение от клиента 1001: у меня вопрос по цене",
    ]);
    expect(texts(await chat.command("start"))).toEqual(["Здравствуйте! Записать вас?"]);
  });

  it("подделанные и устаревшие нажатия игнорируются", async () => {
    const chat = simChat(salonSpec());
    await chat.command("start");
    // Перейти кнопкой в шаг, на который не ведёт ни одна кнопка, нельзя.
    expect(await chat.pressData("g:save_request")).toEqual([]);
    // Выбор услуги не принимается, пока бот не спросил услугу.
    expect(await chat.pressData("p:choose_service:0")).toEqual([]);
    expect(await chat.store.listRows("requests")).toEqual([]);
  });

  it("повтор одного и того же события не дублирует заявку и сообщения", async () => {
    const spec = salonSpec();
    const store = new MemoryStore(
      Object.fromEntries(Object.entries(spec.tables).map(([k, v]) => [k, v.rows ?? []])),
    );
    const outbox = new MemoryOutbox();
    const engine = createEngine({ spec, store, outbox });
    const ev = { chatId: "7", languageCode: "ru" } as const;
    await engine.handle({ kind: "command", command: "start", ...ev });
    await engine.handle({ kind: "callback", data: "g:choose_service", ...ev });
    await engine.handle({ kind: "callback", data: "p:choose_service:1", ...ev });
    await engine.handle({ kind: "text", text: "Аля", ...ev });

    // Два одновременных одинаковых ответа (Telegram повторил вебхук).
    const results = await Promise.all([
      engine.handle({ kind: "text", text: "+77010000000", ...ev }),
      engine.handle({ kind: "text", text: "+77010000000", ...ev }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["conflict", "ok"]);
    expect(await store.listRows("requests")).toHaveLength(1);
    expect(outbox.ownerNotes).toHaveLength(1);
    expect(outbox.sent.filter((m) => m.text === "Спасибо! Мы перезвоним.")).toHaveLength(1);
  });

  it("ветвление по ответу и выбор вариантом", async () => {
    const spec: BotSpec = {
      specVersion: 1,
      bot: { name: "Квиз", languages: ["ru"], defaultLanguage: "ru" },
      tables: {},
      start: "q1",
      steps: {
        q1: {
          type: "ask",
          text: { ru: "Сколько будет 2+2?" },
          input: "choice",
          choices: [
            { value: "3", text: { ru: "3" } },
            { value: "4", text: { ru: "4" } },
          ],
          saveAs: "a1",
          next: "check",
        },
        check: {
          type: "branch",
          if: { var: "a1", op: "eq", value: "4" },
          then: "right",
          else: "wrong",
        },
        right: { type: "end", text: { ru: "Верно!" } },
        wrong: { type: "end", text: { ru: "Не совсем." } },
      },
    };
    const a = simChat(spec, { chatId: "a" });
    await a.command("start");
    expect(texts(await a.press("4"))).toEqual(["Верно!"]);
    const b = simChat(spec, { chatId: "b" });
    await b.command("start");
    expect(texts(await b.press("3"))).toEqual(["Не совсем."]);
  });

  it("зацикленный бот останавливается с ошибкой, а не висит", async () => {
    const spec: BotSpec = {
      specVersion: 1,
      bot: { name: "Петля", languages: ["ru"], defaultLanguage: "ru" },
      tables: {},
      start: "a",
      steps: {
        a: { type: "branch", if: { var: "x", op: "set" }, then: "b", else: "b" },
        b: { type: "branch", if: { var: "x", op: "set" }, then: "a", else: "a" },
      },
    };
    const chat = simChat(spec);
    await expect(chat.command("start")).rejects.toThrow("Слишком много шагов");
    expect(chat.outbox.sent).toEqual([]);
  });
});
