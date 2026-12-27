import { describe, expect, it } from "vitest";
import { answerRow } from "@/core/builder/engine/blocks/web";
import { checkSpec } from "@/core/builder/check";
import { BotSpec } from "@/core/builder/spec";
import type { Step } from "@/core/builder/spec";
import { simChat } from "./sim";

const ru = (text: string) => ({ ru: text });
const URL_ = "https://hooks.example.kz/order";

const bot = (params: Record<string, unknown> = {}, more: Record<string, Step> = {}): BotSpec =>
  BotSpec.parse({
    specVersion: 1,
    bot: { name: "Связь", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "hi",
    steps: {
      hi: { type: "ask", text: ru("Что нужно?"), input: "text", saveAs: "what", next: "send" },
      send: {
        type: "block",
        block: "web.send",
        params: {
          url: URL_,
          fields: [
            { name: "Товар", value: "{what}" },
            { name: "Имя", value: "{user.name}" },
          ],
          wait: true,
          returns: ["price"],
          ...params,
        },
        next: "ok",
        onFail: "bad",
      },
      ok: { type: "end", text: ru("Цена {answer.price}") },
      bad: { type: "end", text: ru("Сервис молчит") },
      ...more,
    },
  });

const open = async (spec: BotSpec, now = { t: Date.parse("2026-12-27T05:00:00Z") }) => {
  const chat = simChat(spec, { userName: "Аня", now: () => new Date(now.t) });
  await chat.command("start");
  return { chat, now };
};
const texts = (m: Array<{ text: string }>) => m.map((x) => x.text);

describe("отправить данные в чужой сервис", () => {
  it("данные уходят, ответ сервиса виден клиенту", async () => {
    const { chat } = await open(bot());
    chat.outbox.service = () => ({ ok: true, body: '{"price": 1200}' });
    expect(texts(await chat.send("Букет"))).toEqual(["Цена 1200"]);
    expect(chat.outbox.calls).toHaveLength(1);
    expect(chat.outbox.calls[0]).toMatchObject({
      url: URL_,
      chatId: "1001",
      data: { Товар: "Букет", Имя: "Аня" },
    });
    expect(await chat.store.dueJobs("2027-01-01T00:00:00Z", 10)).toEqual([]);
  });

  it("отказ ведёт в запасной шаг, владелец получает данные", async () => {
    const { chat } = await open(bot());
    chat.outbox.service = () => ({ ok: false, error: "500" });
    expect(texts(await chat.send("Букет"))).toEqual(["Сервис молчит"]);
    expect(chat.outbox.ownerNotes.join()).toContain("Товар: Букет");
    expect(chat.outbox.ownerNotes.join()).toContain("hooks.example.kz");
  });

  it("без ожидания клиент идёт дальше сразу, сбой видит только владелец", async () => {
    const spec = bot(
      { wait: false, returns: undefined },
      {
        ok: { type: "end", text: ru("Приняли") },
      },
    );
    const { chat } = await open(spec);
    chat.outbox.service = () => ({ ok: false, error: "timeout" });
    expect(texts(await chat.send("Букет"))).toEqual(["Приняли"]);
    expect(chat.outbox.ownerNotes).toHaveLength(1);
  });

  it("функция умерла посреди запроса: через две минуты клиент получает запасной шаг, один раз", async () => {
    const { chat, now } = await open(bot());
    chat.outbox.service = () => {
      throw new Error("функция умерла");
    };
    await expect(chat.send("Букет")).rejects.toThrow();
    expect(texts(await chat.runJobs())).toEqual([]);
    now.t += 3 * 60_000;
    expect(texts(await chat.runJobs())).toEqual(["Сервис молчит"]);
    expect(chat.outbox.ownerNotes.join()).toContain("hooks.example.kz");
    expect(chat.outbox.calls).toHaveLength(1);
    expect(texts(await chat.runJobs())).toEqual([]);
  });

  it("поздний и повторный ответ разговор не двигают", async () => {
    const { chat } = await open(bot());
    chat.outbox.service = () => ({ ok: true, body: '{"price": 5}' });
    await chat.send("Букет");
    const id = chat.outbox.calls[0]!.id;
    const again = await chat.event({
      kind: "service",
      step: "send",
      call: id,
      body: '{"price": 9}',
      hop: 1,
    });
    expect(again).toEqual([]);
  });

  it("два одинаковых события одновременно: сервис получает данные один раз", async () => {
    const { chat } = await open(bot());
    chat.outbox.service = () => ({ ok: true, body: "{}" });
    const ev = { kind: "text" as const, text: "Букет", chatId: "1001" };
    await Promise.all([chat.engine.handle(ev), chat.engine.handle(ev)]);
    expect(chat.outbox.calls).toHaveLength(1);
  });

  it("написал, пока бот ждёт сервис: данные второй раз не уходят", async () => {
    const { chat } = await open(bot());
    let said: string[] = [];
    chat.outbox.service = async () => {
      if (!said.length) said = texts(await chat.send("ну что?"));
      return { ok: true, body: '{"price": 7}' };
    };
    await chat.send("Букет");
    expect(said).toEqual(["Секунду, жду ответ."]);
    expect(texts(chat.outbox.sent).at(-1)).toBe("Цена 7");
    expect(chat.outbox.calls).toHaveLength(1);
  });
});

describe("ответ сервиса", () => {
  it("раскладывается на простые значения", () => {
    expect(answerRow('{"Price":5,"order":{"id":"A-1"},"items":[{"n":"x"}],"имя":"я"}')).toEqual({
      price: 5,
      order_id: "A-1",
      items_0_n: "x",
      text: expect.any(String),
    });
    expect(answerRow("Готово")).toEqual({ text: "Готово" });
    expect(answerRow('"да"')).toEqual({ text: "да" });
    expect(answerRow("")).toEqual({ text: "" });
  });
  it("огромный ответ не раздувает разговор", () => {
    const big = JSON.stringify(
      Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, "x".repeat(5000)])),
    );
    expect(JSON.stringify(answerRow(big)).length).toBeLessThan(20_000);
  });
});

describe("проверка описания", () => {
  const codes = (s: unknown) => {
    const r = checkSpec(s);
    return r.ok ? [] : r.issues.map((i) => i.code);
  };
  it("верное описание проходит", () => expect(codes(bot())).toEqual([]));
  it.each(["http://a.kz/x", "https://localhost/x", "https://10.0.0.1/x", "https://a:b@c.kz/"])(
    "адрес %s не принимается",
    (url) => expect(codes(bot({ url }))).toContain("block_params"),
  );
});
