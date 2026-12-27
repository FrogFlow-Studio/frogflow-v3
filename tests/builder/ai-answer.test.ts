import { describe, expect, it } from "vitest";
import { templateSpec } from "@/core/builder/build/templates";
import { addStep } from "@/core/builder/build/palette";
import { walkScenarios } from "@/core/builder/build/walk";
import { checkSpec } from "@/core/builder/check";
import {
  answerPrompt,
  ASKS_A_DAY,
  grounded,
  readAnswer,
  readRoute,
  routeOptions,
  type AiReply,
} from "@/core/builder/ai/ask";
import type { BotSpec } from "@/core/builder/spec";
import { simChat } from "./sim";

const ru = (text: string) => ({ ru: text });
/** Бот пекарни: вопрос к ИИ из меню и из ответа «не понял», таблица цен владельца. */
const spec = (more: Partial<BotSpec> = {}, params: Record<string, unknown> = {}): BotSpec =>
  ({
    specVersion: 1,
    bot: { name: "Пекарня", languages: ["ru"], defaultLanguage: "ru" },
    tables: {
      prices: {
        label: ru("Цены"),
        fields: {
          name: { type: "text", label: ru("Что") },
          price: { type: "money", label: ru("Цена") },
        },
        rows: [
          { name: "Торт", price: 15000 },
          { name: "Хлеб", price: 400 },
        ],
      },
    },
    start: "hello",
    steps: {
      hello: {
        type: "message",
        text: ru("Привет"),
        buttons: [
          { text: ru("Доставка"), go: "delivery" },
          { text: ru("Вопрос"), go: "ai" },
        ],
      },
      delivery: { type: "end", text: ru("Доставка с 10 до 19") },
      ai: {
        type: "block",
        block: "ai.answer",
        params: {
          text: ru("Спрашивайте"),
          facts: "Работаем с 9:00",
          tables: ["prices"],
          ...params,
        },
        next: "bye",
        onFail: "human",
      },
      bye: { type: "end", text: ru("Пока") },
      human: { type: "handoff", text: ru("Зову человека") },
    },
    ...more,
  }) as BotSpec;

const texts = (chat: ReturnType<typeof simChat>) => chat.outbox.sent.map((m) => m.text);
const voice = (chat: ReturnType<typeof simChat>) =>
  chat.event({ kind: "file", file: { id: "v1", kind: "voice", seconds: 5 } });
const last = (chat: ReturnType<typeof simChat>) => texts(chat).at(-1);

describe("шаг «Ответ ИИ»", () => {
  it("отвечает по данным владельца, помнит разговор и отпускает дальше", async () => {
    const chat = simChat(spec());
    chat.outbox.ai = () => ({ ok: true, text: "Торт стоит 15 000 ₸" });
    await chat.command("start");
    await chat.press("Вопрос");
    expect(last(chat)).toBe("Спрашивайте");
    await chat.send("Сколько стоит торт?");
    expect(last(chat)).toBe("Торт стоит 15 000 ₸");
    const ask = chat.outbox.asks[0]!;
    if (ask.job !== "answer") throw new Error(ask.job);
    expect(ask).toMatchObject({ question: "Сколько стоит торт?", facts: "Работаем с 9:00" });
    expect(ask.rows).toContain("Торт");
    expect(ask.rows.replace(/\D/g, "")).toContain("15000");
    await chat.send("А хлеб?");
    expect(chat.outbox.asks[1]).toMatchObject({
      talk: [["Сколько стоит торт?", "Торт стоит 15 000 ₸"]],
    });
    await chat.press("Вопросов нет");
    expect(last(chat)).toBe("Пока");
  });

  it("не знает: вопрос уходит продавцу, клиент — к человеку", async () => {
    const chat = simChat(spec());
    chat.outbox.ai = () => ({ ok: false, why: "unsure" });
    await chat.command("start");
    await chat.press("Вопрос");
    await chat.send("Можно без глютена?");
    expect(last(chat)).toContain("Зову человека");
    expect(chat.outbox.ownerNotes.join("\n")).toContain("Можно без глютена?");
  });

  it("ИИ закрыт: владелец узнаёт раз в день, клиенты всё равно попадают к человеку", async () => {
    const chat = simChat(spec());
    chat.outbox.ai = () => ({ ok: false, why: "trial" });
    for (let i = 0; i < 2; i++) {
      await chat.command("start");
      await chat.press("Вопрос");
      await chat.send("Есть парковка?");
      expect(last(chat)).toContain("Зову человека");
    }
    const notes = chat.outbox.ownerNotes;
    expect(notes.filter((t) => t.includes("работает на подписке"))).toHaveLength(1);
  });

  it("дописанный вопрос складывается с прежним, старый ответ не приходит", async () => {
    const chat = simChat(spec());
    await chat.command("start");
    await chat.press("Вопрос");
    let free!: (r: AiReply) => void;
    chat.outbox.ai = (ask) =>
      ask.job === "answer" && ask.question === "Торт"
        ? new Promise((done) => (free = done))
        : { ok: true, text: "Второй ответ" };
    const first = chat.send("Торт");
    while (!free) await new Promise((r) => setTimeout(r, 1));
    await chat.send("сколько стоит?");
    expect(chat.outbox.asks[1]).toMatchObject({ question: "Торт\nсколько стоит?" });
    free({ ok: true, text: "Первый ответ" });
    await first;
    expect(texts(chat)).toContain("Второй ответ");
    expect(texts(chat)).not.toContain("Первый ответ");
  });

  it("после дневного предела зовёт человека и модель не спрашивает", async () => {
    const chat = simChat(spec());
    chat.outbox.ai = () => ({ ok: true, text: "Да" });
    await chat.command("start");
    await chat.press("Вопрос");
    for (let i = 0; i < ASKS_A_DAY; i++) await chat.send(`Вопрос ${i}`);
    await chat.command("start");
    await chat.press("Вопрос");
    await chat.send("Ещё один");
    expect(chat.outbox.asks).toHaveLength(ASKS_A_DAY);
    expect(last(chat)).toContain("Зову человека");
  });

  it("функция умерла посреди ответа: через две минуты клиента подхватывает человек", async () => {
    let at = new Date("2026-12-27T08:00:00Z");
    const chat = simChat(spec(), { now: () => at });
    await chat.command("start");
    await chat.press("Вопрос");
    chat.outbox.ai = () => new Promise(() => {});
    void chat.send("Где вы?");
    while (!chat.outbox.asks.length) await new Promise((r) => setTimeout(r, 1));
    at = new Date("2026-12-27T08:03:00Z");
    await chat.runJobs();
    expect(last(chat)).toContain("Зову человека");
  });
});

describe("свободная фраза и голос", () => {
  const smart = (more: Partial<BotSpec> = {}) =>
    spec({ ai: { understand: true, hear: true }, fallback: "ai", ...more });

  it("ведёт в подходящий раздел", async () => {
    const chat = simChat(smart());
    chat.outbox.ai = (ask) =>
      ask.job === "route" ? { ok: true, text: "0" } : { ok: false, why: "model" };
    await chat.command("start");
    await chat.send("а вы привозите?");
    expect(chat.outbox.asks[0]).toMatchObject({ job: "route", options: ["Доставка", "Вопрос"] });
    expect(last(chat)).toBe("Доставка с 10 до 19");
  });

  it("раздел не нашёлся: тот же вопрос сразу получает ответ ИИ", async () => {
    const chat = simChat(smart());
    chat.outbox.ai = (ask) =>
      ask.job === "answer" ? { ok: true, text: "Да, есть" } : { ok: false, why: "unsure" };
    await chat.command("start");
    await chat.send("есть ли парковка?");
    expect(chat.outbox.asks.map((a) => a.job)).toEqual(["route", "answer"]);
    expect(chat.outbox.asks[1]).toMatchObject({ question: "есть ли парковка?" });
    expect(last(chat)).toBe("Да, есть");
  });

  it("голосовое становится текстом и попадает в вопрос", async () => {
    const chat = simChat(smart());
    chat.outbox.ai = (ask) =>
      ask.job === "hear"
        ? { ok: true, text: "сколько стоит хлеб" }
        : { ok: true, text: "Хлеб 400 ₸" };
    await chat.command("start");
    await chat.press("Вопрос");
    await voice(chat);
    expect(chat.outbox.asks.map((a) => a.job)).toEqual(["hear", "answer"]);
    expect(last(chat)).toBe("Хлеб 400 ₸");
    chat.outbox.ai = () => ({ ok: false, why: "model" });
    await voice(chat);
    expect(last(chat)).toBe("Напишите, пожалуйста, текстом.");
  });

  it("без галочек ИИ не зовём", async () => {
    const chat = simChat(spec({ fallback: "delivery" }));
    await chat.command("start");
    await chat.send("что-нибудь");
    await voice(chat);
    expect(chat.outbox.asks).toEqual([]);
  });
});

describe("ответ модели", () => {
  const job = {
    job: "answer" as const,
    question: "Правда торт 9000?",
    facts: "Торт 15 000 ₸. Сайт https://torty.kz, тел. +7 701 123 45 67. Открыты 9:00-19:00",
    rows: "",
    cut: false,
    talk: [],
    lang: "ru" as const,
  };
  const reply = (answer: string, known = true) =>
    readAnswer(JSON.stringify({ known, answer }), job);

  it("пропускает только числа и ссылки владельца", () => {
    expect(reply("Торт стоит 15000 ₸, ждём с 9:00")).toEqual({
      ok: true,
      text: "Торт стоит 15000 ₸, ждём с 9:00",
    });
    expect(reply("Звоните +7 701 123 45 67, https://torty.kz/")).toMatchObject({ ok: true });
    expect(reply("Да, 9000 ₸")).toEqual({ ok: false, why: "unsure" });
    expect(reply("Смотрите https://drugoe.kz")).toEqual({ ok: false, why: "unsure" });
    expect(grounded("Без цифр", "")).toBe(true);
  });

  it("сомнение, пустота и мусор клиенту не показываются", () => {
    expect(reply("Не уверен", false)).toEqual({ ok: false, why: "unsure" });
    expect(reply("")).toEqual({ ok: false, why: "unsure" });
    expect(readAnswer("не знаю", job)).toEqual({ ok: false, why: "model" });
    expect(readRoute('{"n": 7}', 3)).toEqual({ ok: false, why: "unsure" });
    expect(readRoute('{"n": null}', 3)).toEqual({ ok: false, why: "unsure" });
    expect(readRoute('{"n": 2}', 3)).toEqual({ ok: true, text: "2" });
  });

  it("вопрос клиента не попадает в правила, а обрезанные таблицы названы неполными", () => {
    const p = answerPrompt({ ...job, rows: "a", cut: true });
    expect(p.system).not.toContain(job.question);
    expect(p.system).toContain("не целиком");
    expect(p.prompt).toContain(job.question);
  });
});

describe("проверки описания", () => {
  const codes = (s: BotSpec) => {
    const r = checkSpec(s);
    return r.ok ? [] : r.issues.map((i) => i.code);
  };

  it("готовый шаг верен, а таблицу клиентов и пустые сведения не пропускает", () => {
    expect(codes(spec())).toEqual([]);
    expect(codes(spec({}, { facts: "", tables: [] }))).toEqual(["ai_empty"]);
    expect(codes(spec({}, { tables: ["net"] }))).toEqual(["unknown_table"]);
    const saves = spec();
    saves.steps.delivery = { type: "save", table: "prices", values: { name: "x" }, next: "bye" };
    expect(codes(saves)).toContain("ai_private");
  });

  it("добавляется руками, проходит проверочные разговоры", async () => {
    const blank = templateSpec("blank", { locale: "ru", name: "Бот", utcOffset: "+05:00" });
    const { spec: s, id } = addStep(blank, "hello", "button:new", "answer_ai", {
      utcOffset: "+05:00",
    })!;
    expect(s.steps[id]).toMatchObject({ block: "ai.answer" });
    expect(codes(s)).toEqual([]);
    expect((await walkScenarios(spec(), "2026-12-27T08:00:00.000Z")).length).toBeGreaterThan(0);
    expect(routeOptions(spec()).map((o) => o.go)).toEqual(["delivery", "ai"]);
  });
});
