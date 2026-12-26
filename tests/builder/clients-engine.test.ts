import { describe, expect, it } from "vitest";
import type { BotSpec } from "@/core/builder/spec";
import { funnelOf } from "@/core/builder/clients";
import { clubSpec } from "./fixtures";
import { MemoryStore, simChat } from "./sim";

/** Что движок запоминает о клиенте для раздела «Клиенты»: приход, путь, оплаты, отписка. */
const quizSpec = (): BotSpec => ({
  specVersion: 1,
  bot: { name: "Тест", languages: ["ru"], defaultLanguage: "ru" },
  tables: {},
  start: "hello",
  steps: {
    hello: {
      type: "message",
      text: { ru: "Привет" },
      buttons: [{ text: { ru: "Дальше" }, go: "name" }],
    },
    name: { type: "ask", text: { ru: "Имя?" }, input: "text", saveAs: "name", next: "bye" },
    bye: { type: "end", text: { ru: "Спасибо, {name}" } },
    sale: { type: "end", text: { ru: "Скидка" } },
  },
});
const vars = (store: MemoryStore, chat = "1001") => store.conversations.get(chat)!.vars;

describe("память о клиенте", () => {
  it("помнит, когда пришёл, когда писал и до каких шагов дошёл; /start этого не стирает", async () => {
    const store = new MemoryStore();
    let at = new Date("2026-12-01T10:00:00Z");
    const chat = simChat(quizSpec(), { store, now: () => at });
    await chat.command("start");
    at = new Date("2026-12-02T10:00:00Z");
    await chat.press("Дальше");
    await chat.send("Аля");
    await chat.command("start");
    expect(vars(store)).toMatchObject({
      _since: "2026-12-01T10:00:00.000Z",
      _seen: "2026-12-02T10:00:00.000Z",
      _path: "hello,name,bye",
    });
  });

  it("оплата остаётся в карточке клиента с суммой по валютам", async () => {
    const store = new MemoryStore();
    const chat = simChat(clubSpec("KZT", 5000), { store });
    await chat.command("start");
    const pay = (paymentId: string, amount: number, currency: string) =>
      chat.pay({ paymentId, amount, currency, provider: "freedom" });
    await pay("a", 5000, "KZT");
    await pay("b", 3000, "KZT");
    await pay("b", 3000, "KZT");
    await pay("c", 250, "XTR");
    await chat.command("start");
    expect(vars(store)._paid).toMatchObject({ n: 3, KZT: 8000, XTR: 250 });
  });
});

describe("рассылка и клиент", () => {
  it("кнопка рассылки ведёт в шаг, а убранный шаг ведёт в начало", async () => {
    const chat = simChat(quizSpec());
    await chat.command("start");
    await chat.event({ kind: "jump", step: "sale" });
    expect(chat.outbox.sent.at(-1)!.text).toBe("Скидка");
    await chat.event({ kind: "jump", step: "gone" });
    expect(chat.outbox.sent.at(-1)!.text).toBe("Привет");
  });

  it("отписка не ломает вопрос, на котором клиент остановился, и её можно вернуть", async () => {
    const store = new MemoryStore();
    const chat = simChat(quizSpec(), { store });
    await chat.command("start");
    await chat.press("Дальше");
    await chat.pressData("sub:off");
    expect(vars(store)._off).toBe(true);
    await chat.send("Аля");
    expect(chat.outbox.sent.at(-1)!.text).toBe("Спасибо, Аля");
    await chat.command("start");
    expect(vars(store)._off).toBe(true);
    await chat.pressData("sub:on");
    expect(vars(store)._off).toBeUndefined();
    await chat.command("stop");
    expect(vars(store)._off).toBe(true);
  });

  it("написал после остановки бота: снова доступен", async () => {
    const store = new MemoryStore();
    const chat = simChat(quizSpec(), { store });
    await chat.command("start");
    store.conversations.get("1001")!.vars._gone = true;
    await chat.command("start");
    expect(vars(store)._gone).toBeUndefined();
  });
});

describe("воронка", () => {
  const visit = (path: string, waiting: string | null) => ({
    path,
    waiting,
    source: null,
    paid: null,
  });
  it("дошедший до конца не считается потерянным, даже если снова открыл бота", () => {
    const { steps } = funnelOf(quizSpec(), [
      visit("hello,name", "name"),
      visit("hello,name,bye", "hello"),
    ]);
    expect(steps.map((s) => [s.id, s.reached, s.stopped])).toEqual([
      ["hello", 2, 0],
      ["name", 2, 1],
      ["bye", 1, 1],
    ]);
  });
});
