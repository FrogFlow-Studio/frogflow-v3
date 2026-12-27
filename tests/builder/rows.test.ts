import { describe, expect, it } from "vitest";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec, Step } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

const ru = (s: string) => ({ ru: s });

/** Заявки с путём «новая — в работе — готово» и товары, у которых сумма считается сама. */
function spec(steps: Record<string, Step>, start = "ask"): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Мастерская", languages: ["ru"], defaultLanguage: "ru" },
    tables: {
      requests: {
        label: ru("Заявки"),
        fields: {
          text: { type: "text", label: ru("Что сделать") },
          phone: { type: "phone", label: ru("Телефон") },
          status: {
            type: "status",
            label: ru("Статус"),
            options: [
              { value: "new", text: ru("Новая") },
              { value: "work", text: ru("В работе"), say: ru("Взяли в работу: {row.text}") },
              { value: "done", text: ru("Готово"), say: ru("Готово: {row.text}. Ждём вас!") },
            ],
          },
          price: { type: "money", label: ru("Цена") },
          qty: { type: "number", label: ru("Штук") },
          sum: { type: "calc", label: ru("Сумма"), expr: "{price} * {qty}" },
        },
      },
    },
    start,
    steps: { ...steps, bye: { type: "end" } },
  };
}
const saving: Record<string, Step> = {
  ask: { type: "ask", text: ru("Что сделать?"), input: "text", saveAs: "what", next: "put" },
  put: {
    type: "save",
    table: "requests",
    values: { text: "{what}", price: "500", qty: "3" },
    next: "bye",
  },
};
const row = (id: string, chat: string, more = {}) => ({
  id,
  chat_id: chat,
  text: `Заказ ${id}`,
  phone: "+7 701 000 00 01",
  status: "new",
  ...more,
});

describe("новая строка", () => {
  it("получает номер и первый статус", async () => {
    const chat = simChat(spec(saving));
    await chat.command("start");
    await chat.send("Ремонт");
    const [saved] = await chat.store.listRows("requests");
    expect(saved).toMatchObject({
      text: "Ремонт",
      status: "new",
      id: expect.stringMatching(/^r\w+/),
    });
  });
});

describe("проверка столбцов", () => {
  const broken = (change: (s: BotSpec) => void) => {
    const s = structuredClone(spec(saving));
    change(s);
    const r = checkSpec(s);
    return r.ok ? [] : r.issues.map((i) => i.code);
  };
  it("статусы и формула без ошибок проходят", () => expect(broken(() => {})).toEqual([]));
  it("статус без вариантов, формула без столбца и чужая переменная не проходят", () => {
    expect(broken((s) => delete s.tables.requests!.fields.status!.options)).toEqual(["bad_column"]);
    expect(broken((s) => (s.tables.requests!.fields.sum!.expr = "{price} * {nope}"))).toEqual([
      "bad_column",
    ]);
    expect(
      broken((s) => (s.tables.requests!.fields.status!.options![1]!.say = ru("{row.nope}"))),
    ).toEqual(["unknown_variable"]);
  });
});

describe("продавец меняет строку клиента", () => {
  const start = async () => {
    const store = new MemoryStore({ requests: [row("r1", "1")] });
    const chat = simChat(spec(saving), { store });
    await chat.command("start");
    return { store, chat };
  };
  const set = (chat: Awaited<ReturnType<typeof start>>["chat"], to: Record<string, string>) =>
    chat.engine.process({ kind: "row_set", chatId: "1", table: "requests", id: "r1", set: to });

  it("новый статус приходит клиенту один раз, даже при двух нажатиях сразу", async () => {
    const { store, chat } = await start();
    const before = chat.outbox.sent.length;
    const both = await Promise.all([set(chat, { status: "work" }), set(chat, { status: "work" })]);
    expect(both.map((r) => r.status)).toEqual(["ok", "ok"]);
    expect(chat.outbox.sent.slice(before).map((m) => m.text)).toEqual(["Взяли в работу: Заказ r1"]);
    expect((await store.listRows("requests"))[0]).toMatchObject({ status: "work" });
  });

  it("правка обычного столбца молчит, вопрос клиенту не сбивается", async () => {
    const { store, chat } = await start();
    const before = chat.outbox.sent.length;
    await set(chat, { text: "Другое" });
    expect(chat.outbox.sent).toHaveLength(before);
    expect((await store.listRows("requests"))[0]).toMatchObject({ text: "Другое" });
    await chat.send("Покраска");
    expect(await store.listRows("requests")).toHaveLength(2);
  });
});

describe("бот работает со строками сам", () => {
  const find = (params: Record<string, unknown> = {}): Record<string, Step> => ({
    ask: { type: "ask", text: ru("Телефон?"), input: "text", saveAs: "tel", next: "find" },
    find: {
      type: "block",
      block: "table.find",
      params: {
        table: "requests",
        by: "phone",
        value: "{tel}",
        label: "text",
        saveAs: "req",
        ...params,
      },
      next: "show",
      onFail: "none",
    },
    show: { type: "message", text: ru("{req.text}: {req.status}, {req.sum} тг"), next: "work" },
    work: {
      type: "block",
      block: "table.change",
      params: { row: "req", table: "requests", set: { status: "done" } },
      next: "after",
    },
    after: { type: "message", text: ru("Стало: {req.status}"), next: "drop" },
    drop: {
      type: "block",
      block: "table.drop",
      params: { row: "req", table: "requests" },
      next: "bye",
    },
    none: { type: "message", text: ru("Не нашли"), next: "bye" },
  });
  const one = row("r1", "9", { price: 500, qty: 3 });

  it("описание проходит проверку", () => {
    expect(checkSpec(spec(find()))).toMatchObject({ ok: true });
  });
  it("находит по телефону в любой записи, меняет и убирает", async () => {
    const store = new MemoryStore({ requests: [one, row("r2", "9", { phone: "+77770000000" })] });
    const chat = simChat(spec(find()), { store });
    await chat.command("start");
    const said = await chat.send("8 701 000-00-01");
    expect(said.map((m) => m.text)).toEqual(["Заказ r1: Новая, 1500 тг", "Стало: Готово"]);
    expect(await store.listRows("requests")).toHaveLength(2);
    const left = await store.listRecords("requests", { offset: 0, limit: 10 });
    expect(left.map((r) => r.row.id)).toEqual(["r2"]);
    expect(await store.findRows("requests", "r1")).toEqual([]);
  });
  it("нескольких показывает кнопками, ни одной ведёт в «не нашли»", async () => {
    const store = new MemoryStore({ requests: [one, row("r2", "9")] });
    const chat = simChat(spec(find()), { store });
    await chat.command("start");
    const [m] = await chat.send("77010000001");
    expect(m!.buttons!.map((b) => b.text)).toEqual(["Заказ r1", "Заказ r2"]);
    const next = await chat.press("Заказ r2");
    expect(next[0]!.text).toBe("Заказ r2: Новая, 0 тг");
    await chat.command("start");
    expect((await chat.send("123"))[0]!.text).toBe("Не нашли");
  });
  it("«только свои» не показывает чужие строки", async () => {
    const store = new MemoryStore({ requests: [one] });
    const chat = simChat(spec(find({ mine: true })), { store });
    await chat.command("start");
    expect((await chat.send("77010000001"))[0]!.text).toBe("Не нашли");
  });
});
