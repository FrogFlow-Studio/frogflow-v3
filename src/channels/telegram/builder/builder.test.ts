import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import type { BotSpec, Step } from "@/core/builder/spec";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { fakeDb } from "../../../../tests/fake-db";
import { clubSpec } from "../../../../tests/builder/fixtures";
import { MemoryStore } from "@/core/builder/sim/memory";
import { telegramApi } from "../api";
import type { TelegramUpdate } from "../types";

/**
 * Бот из конструктора от Update до запросов в Telegram: настоящие обработчик, движок и
 * клиент Bot API, подменены сеть (fetch) и таблицы builder (их проверяет
 * scripts/builder-db-test.sh на настоящей базе).
 */
let store = new MemoryStore();
vi.mock("@/core/builder/store.server", () => ({ builderStore: () => store }));
const reported: Array<{ message: string; where: string }> = [];
vi.mock("@/lib/errors", async (orig) => ({
  ...(await orig<typeof import("@/lib/errors")>()),
  reportError: async (e: unknown, o: { where: string }) =>
    void reported.push({ message: e instanceof Error ? e.message : String(e), where: o.where }),
}));
/** Что бот спросил у ИИ и что ИИ «ответил»; голос по-настоящему скачивается. */
const asked: Array<Record<string, unknown>> = [];
vi.mock("@/core/builder/ai/ask.server", () => ({
  askAi: async (
    _ctx: unknown,
    ask: Record<string, unknown>,
    deps: { voice: (file: string) => Promise<{ bytes: Uint8Array; ext: string } | null> },
  ) => {
    asked.push(ask);
    if (ask.job !== "hear") return { ok: true, text: "Работаем с 9:00" };
    const v = await deps.voice(String(ask.file));
    return v
      ? { ok: true, text: `до скольки ${v.ext} ${v.bytes.length}` }
      : { ok: false, why: "model" };
  },
}));
const { handleTelegramUpdate } = await import("../handle-update");
const { runBuilderJobsFor, runTestJobsFor } = await import("./handle.server");

const SELLER = 777;
const BUYER = 5;
type Call = { method: string; p: Record<string, unknown> };
let calls: Call[] = [];
/** Ответ Telegram на метод: null — обычный успех. */
let answer: (method: string, p: Record<string, unknown>) => Response | null = () => null;

beforeEach(() => {
  setEnvForTests({});
  store = new MemoryStore();
  calls = [];
  reported.length = 0;
  answer = () => null;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const method = String(url).split("/").at(-1)!;
    const p = JSON.parse(String(init.body)) as Record<string, unknown>;
    calls.push({ method, p });
    const special = answer(method, p);
    if (special) return special;
    const result =
      method === "createChatInviteLink"
        ? { invite_link: "https://t.me/+club" }
        : method === "sendPoll"
          ? { message_id: 1, poll: { id: "poll1" } }
          : { message_id: calls.length };
    return new Response(JSON.stringify({ ok: true, result }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setEnvForTests(undefined);
});

const refuse = (code: number, description: string) =>
  new Response(JSON.stringify({ ok: false, error_code: code, description }), { status: code });

let bots = 0;
function bot(spec: BotSpec, over: { status?: string; blocked?: number } = {}) {
  // Описание версии держится в памяти функции, поэтому у каждого теста свой магазин.
  const id = `00000000-0000-4000-8000-${String(++bots).padStart(12, "0")}`;
  const db = fakeDb();
  db.tables.app_settings = [{ bot_id: id, key: "admin_chat_id", value: String(SELLER) }];
  if (over.blocked) db.tables.blocked_users = [{ bot_id: id, telegram_id: over.blocked }];
  const versions = {
    select: () => versions,
    eq: () => versions,
    // Переписка и рассылки проверены на своей базе: tests/builder/clients-db.test.ts.
    in: () => versions,
    insert: async () => ({ error: null }),
    order: async () => ({ data: [], error: null }),
    maybeSingle: async () => ({ data: { spec }, error: null }),
  };
  const ctx = {
    tenant: {
      id,
      status: over.status ?? "active",
      telegramTokenEnc: "enc",
      ownerTelegramId: null,
      pausedMessage: "Бот на паузе",
      modules: { blocked: true },
      settings: { served_by: "v2", builder: { live_version: 1 } },
    },
    db: Object.assign(db, { schema: () => ({ from: () => versions }) }),
    timezone: "Asia/Almaty",
    secrets: { telegramToken: () => "T" },
  } as unknown as TenantContext;
  const api = telegramApi("T");
  let n = 0;
  return {
    ctx,
    api,
    send: (u: Omit<TelegramUpdate, "update_id">) =>
      handleTelegramUpdate(ctx, api, { update_id: ++n, ...u } as TelegramUpdate),
  };
}

const from = { id: BUYER, first_name: "Аля", language_code: "ru" };
const chat = { id: BUYER, type: "private" as const };
const message = (extra: Record<string, unknown>) =>
  ({ message: { message_id: 1, chat, from, ...extra } }) as Omit<TelegramUpdate, "update_id">;
const say = (text: string) => message({ text });
const press = (data: string, who = BUYER) =>
  ({
    callback_query: {
      id: "q",
      data,
      from: { id: who },
      message: { message_id: 9, chat: { id: who } },
    },
  }) as unknown as Omit<TelegramUpdate, "update_id">;
const preCheckout = (amount: number) =>
  ({
    pre_checkout_query: {
      id: "pq",
      from,
      currency: "XTR",
      total_amount: amount,
      invoice_payload: "inv:1",
    },
  }) as unknown as Omit<TelegramUpdate, "update_id">;
const paid = message({
  successful_payment: {
    currency: "XTR",
    total_amount: 250,
    invoice_payload: "inv:1",
    telegram_payment_charge_id: "stx1",
  },
});
const to = (id: number) => calls.filter((c) => String(c.p.chat_id) === String(id));
const textsTo = (id: number) => to(id).map((c) => String(c.p.text ?? c.p.caption ?? ""));

const ru = (s: string) => ({ ru: s });
function flow(steps: Record<string, Step>): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Проба", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "a",
    steps: { ...steps, done: { type: "end", text: ru("Готово") } },
  };
}
function transferSpec(): BotSpec {
  const s = clubSpec("KZT", 5000);
  s.steps.bill = {
    type: "block",
    block: "pay.transfer",
    params: { product: "club", title: ru("Клуб"), amount: 5000, to: "Kaspi +7 701 000 00 00" },
    next: "wait",
    onFail: "oops",
  };
  return s;
}

describe("бот из конструктора: Звёзды Telegram", () => {
  it("счёт, предпроверка, оплата, ссылка; повтор оплаты ничего не выдаёт второй раз", async () => {
    const b = bot(clubSpec());
    await b.send(say("/start"));
    await b.send(press("g:bill"));
    expect(calls.find((c) => c.method === "sendInvoice")!.p).toMatchObject({
      payload: "inv:1",
      currency: "XTR",
      prices: [{ label: "Клуб, 1 месяц", amount: 250 }],
    });
    await b.send(preCheckout(250));
    expect(calls.at(-1)).toEqual({
      method: "answerPreCheckoutQuery",
      p: { pre_checkout_query_id: "pq", ok: true },
    });
    await b.send(paid);
    await b.send(paid);
    expect(calls.filter((c) => c.method === "createChatInviteLink")).toHaveLength(1);
    expect(textsTo(BUYER).join("\n")).toContain("https://t.me/+club");
    expect(await store.listRows("payments")).toMatchObject([
      { id: "stx1", amount: 250, provider: "stars", status: "paid" },
    ]);
    expect(textsTo(SELLER)).toHaveLength(1);
    expect(textsTo(SELLER)[0]).toContain("stx1");
    expect(reported).toEqual([]);
  });

  it("предпроверка: чужая сумма и бот на паузе получают отказ с объяснением", async () => {
    const b = bot(clubSpec());
    await b.send(press("g:bill"));
    await b.send(preCheckout(1));
    const no = { ok: false, error_message: "Счёт устарел, запросите новый" };
    expect(calls.at(-1)!.p).toMatchObject(no);
    await bot(clubSpec(), { status: "paused" }).send(preCheckout(250));
    expect(calls.at(-1)!.p).toMatchObject(no);
  });

  it("оплату не удалось записать: продавец узнаёт сумму и номер, ошибка в журнале", async () => {
    const b = bot(clubSpec());
    await b.send(press("g:bill"));
    store.commit = async () => {
      throw new Error("база недоступна");
    };
    await b.send(paid);
    expect(textsTo(SELLER)).toHaveLength(1);
    expect(textsTo(SELLER)[0]).toContain("stx1");
    expect(textsTo(SELLER)[0]).toContain("250");
    expect(reported).toContainEqual({ message: "база недоступна", where: "builder.payment" });
  });

  it("оплата доходит и у заблокированного клиента, и у бота на паузе", async () => {
    const b = bot(clubSpec(), { status: "paused", blocked: BUYER });
    await b.send(paid);
    expect(await store.findRows("payments", "stx1")).toHaveLength(1);
  });
});

describe("бот из конструктора: перевод и кнопки продавца", () => {
  it("«Деньги пришли» нажимает только продавец, доступ выдаётся один раз", async () => {
    const b = bot(transferSpec());
    await b.send(say("/start"));
    await b.send(press("g:bill"));
    await b.send(press("k:1"));
    const note = to(SELLER).at(-1)!;
    expect(note.p.reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: "Деньги пришли", callback_data: "own:paid:1", style: "success" },
          { text: "Не пришли", callback_data: "own:no:1", style: "danger" },
        ],
      ],
    });
    await b.send(press("own:paid:1", BUYER));
    expect(calls.at(-1)!.p).toMatchObject({ text: "⛔" });
    expect(await store.listRows("payments")).toEqual([]);
    await b.send(press("own:paid:1", SELLER));
    await b.send(press("own:paid:1", SELLER));
    expect(await store.listRows("payments")).toHaveLength(1);
    expect(calls.filter((c) => c.method === "createChatInviteLink")).toHaveLength(1);
    expect(calls.at(-1)).toMatchObject({
      method: "answerCallbackQuery",
      p: { text: "Счёт №1 уже отмечен оплаченным.", show_alert: true },
    });
  });

  it("чек в PDF уходит продавцу файлом, имя клиента не ломает разметку", async () => {
    const b = bot(transferSpec());
    await b.send(press("g:bill"));
    await b.send(press("k:1"));
    await b.send(
      message({
        from: { ...from, first_name: "<b>Аля" },
        document: { file_id: "PDF1", mime_type: "application/pdf" },
      }),
    );
    expect(to(SELLER).find((c) => c.method === "sendDocument")!.p.document).toBe("PDF1");
    expect(textsTo(SELLER).at(-1)).toContain("&lt;b&gt;Аля");
  });
});

describe("бот из конструктора: виды сообщений", () => {
  it("альбом уходит группой, текст с цветными кнопками по две в ряд отдельно", async () => {
    const b = bot(
      flow({
        a: {
          type: "message",
          text: ru("Афиша"),
          columns: 2,
          album: [
            { kind: "photo", url: "https://x.kz/1.jpg" },
            { kind: "video", url: "https://x.kz/2.mp4" },
          ],
          buttons: [
            { text: ru("Купить"), go: "done", style: "success" },
            { text: ru("Где"), go: "done" },
            { text: ru("Кто"), go: "done" },
          ],
        },
      }),
    );
    await b.send(say("/start"));
    expect(calls.map((c) => c.method)).toEqual(["sendMediaGroup", "sendMessage"]);
    expect(calls[0]!.p.media).toEqual([
      { type: "photo", media: "https://x.kz/1.jpg" },
      { type: "video", media: "https://x.kz/2.mp4" },
    ]);
    const kb = (calls[1]!.p.reply_markup as { inline_keyboard: unknown[][] }).inline_keyboard;
    expect(kb.map((r) => r.length)).toEqual([2, 1]);
    expect(kb[0]![0]).toEqual({ text: "Купить", callback_data: "g:done", style: "success" });
  });

  it("битая картинка: текст с кнопками всё равно приходит", async () => {
    answer = (m) => (m === "sendPhoto" ? refuse(400, "wrong file identifier") : null);
    const b = bot(
      flow({
        a: {
          type: "message",
          text: ru("Афиша"),
          media: { kind: "photo", url: "https://x.kz/404.jpg" },
          buttons: [{ text: ru("Купить"), go: "done" }],
        },
      }),
    );
    await b.send(say("/start"));
    expect(calls.map((c) => c.method)).toEqual(["sendPhoto", "sendMessage"]);
    expect(calls[1]!.p.reply_markup).toBeDefined();
  });

  it("обрыв при отправке фото: повтора и второго сообщения нет, ошибка в журнале", async () => {
    answer = (m) => (m === "sendPhoto" ? new Response("{}", { status: 502 }) : null);
    const b = bot(
      flow({
        a: {
          type: "message",
          text: ru("Афиша"),
          media: { kind: "photo", url: "https://x.kz/1.jpg" },
          buttons: [{ text: ru("Купить"), go: "done" }],
        },
      }),
    );
    await b.send(say("/start"));
    expect(calls.map((c) => c.method)).toEqual(["sendPhoto"]);
    expect(reported).toHaveLength(1);
  });

  it("клиент остановил бота: это не поломка", async () => {
    answer = () => refuse(403, "Forbidden: bot was blocked by the user");
    await bot(flow({ a: { type: "message", text: ru("Привет"), next: "done" } })).send(
      say("/start"),
    );
    expect(reported).toEqual([]);
  });

  it("номер: чужой контакт не принимается, свой принимается, клавиатура убирается", async () => {
    const b = bot(
      flow({
        a: { type: "ask", input: "phone", own: true, text: ru("Номер?"), saveAs: "p", next: "b" },
        b: { type: "message", text: ru("Ваш {p}"), next: "done" },
      }),
    );
    await b.send(say("/start"));
    expect(calls[0]!.p.reply_markup).toMatchObject({ keyboard: [[{ request_contact: true }]] });
    await b.send(message({ contact: { phone_number: "77010000000", user_id: 99 } }));
    expect(textsTo(BUYER).join()).not.toContain("Ваш");
    await b.send(message({ contact: { phone_number: "77011234567", user_id: BUYER } }));
    const got = to(BUYER).find((c) => c.p.text === "Ваш +77011234567")!;
    expect(got.p.reply_markup).toEqual({ remove_keyboard: true });
  });

  it("место: кнопка просит его, ответ сохраняется", async () => {
    const b = bot(
      flow({
        a: { type: "ask", input: "location", text: ru("Где вы?"), saveAs: "l", next: "done" },
      }),
    );
    await b.send(say("/start"));
    expect(calls[0]!.p.reply_markup).toMatchObject({ keyboard: [[{ request_location: true }]] });
    await b.send(message({ location: { latitude: 43.2, longitude: 76.9 } }));
    expect(textsTo(BUYER)).toContain("Готово");
  });

  it("опрос: не анонимный, голос продолжает разговор, отозванный голос ничего не делает", async () => {
    const b = bot(
      flow({
        a: {
          type: "poll",
          text: ru("Столица?"),
          options: [
            { value: "ast", text: ru("Астана") },
            { value: "ala", text: ru("Алматы") },
          ],
          correct: 0,
          saveAs: "v",
          next: "b",
        },
        b: { type: "message", text: ru("Ответ {v}"), next: "done" },
      }),
    );
    await b.send(say("/start"));
    expect(calls[0]).toMatchObject({
      method: "sendPoll",
      p: { type: "quiz", is_anonymous: false, correct_option_ids: [0] },
    });
    const vote = (option_ids: number[]) =>
      ({ poll_answer: { poll_id: "poll1", user: from, option_ids } }) as never;
    await b.send(vote([]));
    expect(textsTo(BUYER)).not.toContain("Готово");
    await b.send(vote([1]));
    expect(textsTo(BUYER).at(-1)).toBe("Готово");
  });
});

describe("бот из конструктора: кому отвечаем", () => {
  const hello = () => flow({ a: { type: "message", text: ru("Привет"), next: "done" } });

  it("группы и каналы бот не слушает, заблокированному молчит, на паузе говорит одно", async () => {
    await bot(hello()).send({
      message: { message_id: 1, chat: { id: -5, type: "group" }, from, text: "/start" },
    } as never);
    await bot(hello(), { blocked: BUYER }).send(say("/start"));
    expect(calls).toEqual([]);
    await bot(hello(), { status: "paused" }).send(say("/start"));
    expect(textsTo(BUYER)).toEqual(["Бот на паузе"]);
  });

  it("описание не читается: клиенту ничего лишнего, ошибка в журнале", async () => {
    await bot({ specVersion: 1 } as unknown as BotSpec).send(say("/start"));
    expect(calls).toEqual([]);
    expect(reported[0]!.where).toBe("telegram.update");
  });
});

describe("бот из конструктора: группа", () => {
  const GROUP = -100500;
  const group = { id: GROUP, type: "supergroup" as const };
  const party = (over: Partial<NonNullable<BotSpec["group"]>> = {}) => ({
    ...flow({ a: { type: "message" as const, text: ru("Привет"), next: "done" } }),
    group: {
      welcome: ru("Рады вам, {user.name}!"),
      answers: [{ any: ["цена", "сколько стоит"], text: ru("Вход 5000 ₸") }],
      ...over,
    },
  });
  const guest = { id: 42, first_name: "Дана", language_code: "ru" };
  const came = {
    message: { message_id: 7, chat: group, from: guest, new_chat_members: [guest] },
  } as never;
  const cameToo = {
    chat_member: {
      chat: group,
      from: guest,
      old_chat_member: { status: "left", user: guest },
      new_chat_member: { status: "member", user: guest },
    },
  } as never;
  const wrote = (text: string) =>
    ({ message: { message_id: 8, chat: group, from: guest, text } }) as never;
  const human = (who: number) =>
    ({
      callback_query: {
        id: "q",
        from: { id: who, language_code: "ru" },
        data: String(
          (
            calls.find((c) => c.p.reply_markup)!.p.reply_markup as {
              inline_keyboard: Array<Array<{ callback_data: string }>>;
            }
          ).inline_keyboard[0]![0]!.callback_data,
        ),
        message: { message_id: 9, chat: group },
      },
    }) as never;
  const methods = () => calls.map((c) => c.method);

  it("новичка приветствует один раз, хотя Telegram сообщает о нём дважды", async () => {
    const b = bot(party());
    await Promise.all([b.send(came), b.send(cameToo)]);
    expect(textsTo(GROUP)).toEqual(["Рады вам, Дана!"]);
    expect(methods()).toEqual(["sendMessage"]);
  });

  it("проверка: новичок молчит, пока сам не нажмёт кнопку, чужое нажатие не в счёт", async () => {
    const b = bot(party({ check: true }));
    await b.send(came);
    expect(methods()).toEqual(["restrictChatMember", "sendMessage"]);
    expect(calls[0]!.p).toMatchObject({ user_id: 42, permissions: { can_send_messages: false } });
    const press42 = human(42);
    await b.send(human(43));
    expect(methods().slice(2)).toEqual(["answerCallbackQuery"]);
    expect(calls[2]!.p.show_alert).toBe(true);
    await b.send(press42);
    expect(calls[3]!.p).toMatchObject({ user_id: 42, permissions: { can_send_messages: true } });
    // Старая кнопка второй раз ничего не снимает: админ мог заглушить человека сам.
    const before = calls.length;
    await b.send(press42);
    expect(methods().slice(before)).toEqual(["answerCallbackQuery"]);
  });

  it("нет прав админа: приветствие без кнопки и одно слово владельцу", async () => {
    answer = (m) => (m === "restrictChatMember" ? refuse(400, "not enough rights") : null);
    const b = bot(party({ check: true }));
    await b.send(came);
    expect(
      calls.find((c) => c.p.chat_id === GROUP && c.method === "sendMessage")!.p,
    ).not.toHaveProperty("reply_markup");
    expect(textsTo(SELLER)).toHaveLength(1);
  });

  it("отвечает на слово раз в минуту и молчит на остальное", async () => {
    const b = bot(party());
    await b.send(wrote("А сколько стоит вход?"));
    await b.send(wrote("какая цена"));
    await b.send(wrote("привет всем"));
    expect(textsTo(GROUP)).toEqual(["Вход 5000 ₸"]);
    expect(calls[0]!.p.reply_parameters).toMatchObject({ message_id: 8 });
  });

  it("настроек группы нет: бот в группе молчит", async () => {
    const { group: _, ...plain } = party();
    const b = bot(plain);
    await b.send(came);
    await b.send(wrote("цена"));
    expect(calls).toEqual([]);
  });
});

describe("бот из конструктора: заявка в закрытый канал", () => {
  const ask = {
    chat_join_request: { chat: { id: -100777, title: "Клуб" }, from, user_chat_id: BUYER },
  } as never;
  const club = (): BotSpec => ({
    ...flow({
      a: { type: "message", text: ru("Привет"), next: "done" },
      rules: {
        type: "message",
        text: ru("Правила клуба {join.title}"),
        buttons: [{ text: ru("Согласен"), go: "let" }],
      },
      let: { type: "block", block: "access.approve", params: {}, next: "done", onFail: "done" },
    }),
    join: { go: "rules" },
  });

  it("человек видит правила в личке, после согласия бот принимает заявку", async () => {
    const b = bot(club());
    await b.send(ask);
    expect(textsTo(BUYER)).toEqual(["Правила клуба Клуб"]);
    const kb = (
      to(BUYER)[0]!.p.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }
    ).inline_keyboard;
    await b.send(press(kb[0]![0]!.callback_data));
    expect(calls.filter((c) => c.method === "approveChatJoinRequest").map((c) => c.p)).toEqual([
      { chat_id: "-100777", user_id: BUYER },
    ]);
    expect(textsTo(BUYER)).toContain("Готово");
  });
});

describe("бот из конструктора: минутный крон", () => {
  it("два запуска одновременно шлют напоминание один раз", async () => {
    const b = bot(
      flow({
        a: { type: "message", text: ru("Привет"), buttons: [{ text: ru("Да"), go: "r" }] },
        r: { type: "message", text: ru("Напоминаем"), next: "done" },
      }),
    );
    await b.send(say("/start"));
    await store.putJob({ key: "k", chatId: "5", step: "r", at: "2026-01-01T00:00:00.000Z" });
    await Promise.all([1, 2].map(() => runBuilderJobsFor(b.ctx, b.api, 1)));
    await runBuilderJobsFor(b.ctx, b.api, 1);
    expect(textsTo(BUYER).filter((t) => t === "Напоминаем")).toHaveLength(1);
  });
});

describe("бот из конструктора: сканер билетов", () => {
  it("/scan продавцу открывает сканер, клиенту отвечает как обычно", async () => {
    const b = bot(flow({ a: { type: "message", text: ru("Привет"), next: "done" } }));
    const seller = { id: SELLER, type: "private" as const };
    await b.send({
      message: {
        message_id: 1,
        chat: seller,
        from: { id: SELLER, first_name: "Продавец" },
        text: "/scan",
      },
    } as unknown as Omit<TelegramUpdate, "update_id">);
    const scanner = to(SELLER).at(-1)!;
    expect(scanner.p.text).toContain("Сканер билетов");
    expect(scanner.p.reply_markup).toEqual({
      inline_keyboard: [
        [{ text: "Открыть сканер", web_app: { url: `https://app.test/scan/${b.ctx.tenant.id}` } }],
      ],
    });
    await b.send(say("/scan"));
    expect(textsTo(BUYER).join(" ")).not.toContain("Сканер");
  });
});

describe("бот из конструктора: разговор с человеком", () => {
  const shop = () =>
    flow({
      a: {
        type: "message",
        text: ru("Меню"),
        buttons: [
          { text: ru("Позвать человека"), go: "human" },
          { text: ru("Имя"), go: "name" },
        ],
      },
      human: { type: "handoff", text: ru("Сейчас ответим.") },
      name: {
        type: "ask",
        input: "text",
        text: ru("Как вас зовут?"),
        saveAs: "name",
        next: "thanks",
      },
      thanks: { type: "notify_owner", text: ru("Заявка: {name}"), next: "done" },
    });
  const noteAbout = (part: string) =>
    calls.filter((c) => c.p.chat_id === String(SELLER) && String(c.p.text).includes(part)).at(-1)!
      .p;
  /** Продавец отвечает свайпом на записку бота. */
  const reply = (
    note: string,
    who = SELLER,
    extra: Record<string, unknown> = { text: "Скидка 10%" },
  ) =>
    ({
      message: {
        message_id: 70,
        chat: { id: who, type: "private" },
        from: { id: who, first_name: "Продавец" },
        reply_to_message: { message_id: 60, text: note, from: { id: 1, is_bot: true } },
        ...extra,
      },
    }) as unknown as Omit<TelegramUpdate, "update_id">;

  it("продавец отвечает на записку, клиент получает ответ и пишет ему дальше", async () => {
    const b = bot(shop());
    await b.send(say("/start"));
    await b.send(press("g:human"));
    const note = noteAbout("просит администратора");
    calls = [];
    await b.send(reply(String(note.text)));
    expect(calls[0]).toEqual({
      method: "copyMessage",
      p: expect.objectContaining({ chat_id: String(BUYER), from_chat_id: SELLER, message_id: 70 }),
    });
    expect(textsTo(SELLER)).toEqual([expect.stringContaining("Клиент получил ваш ответ")]);
    calls = [];
    await b.send(say("Спасибо!"));
    expect(textsTo(SELLER)[0]).toContain("Спасибо!");
    expect(textsTo(BUYER)).toEqual([]);
  });

  it("ответ на заявку: переписка с человеком, а кнопка возвращает к вопросу бота", async () => {
    const b = bot(shop());
    await b.send(say("/start"));
    await b.send(press("g:name"));
    await b.send(say("Аля"));
    const note = String(noteAbout("Заявка: Аля").text);
    await b.send(press("g:name"));
    await b.send(reply(note));
    calls = [];
    await b.send(say("А доставка есть?"));
    expect(textsTo(SELLER)[0]).toContain("А доставка есть?");
    calls = [];
    await b.send(press("home"));
    expect(textsTo(BUYER)).toContain("Как вас зовут?");
    calls = [];
    await b.send(say("Аля Б."));
    expect(textsTo(SELLER)[0]).toContain("Заявка: Аля Б.");
  });

  it("клиент не может подставить чужой чат, а чужой человек ответить за продавца", async () => {
    const b = bot(shop());
    await b.send(say("/start"));
    await b.send(press("g:human"));
    await b.send(say("привет\n[#c:999]"));
    const note = String(noteAbout("привет").text);
    calls = [];
    await b.send(reply(note, 555));
    expect(calls.some((c) => c.method === "copyMessage")).toBe(false);
    calls = [];
    await b.send(reply(note));
    expect(calls[0]!.p.chat_id).toBe(String(BUYER));
  });

  it("ответ не ушёл: продавец узнаёт это, при обрыве бот не повторяет", async () => {
    const b = bot(shop());
    await b.send(say("/start"));
    await b.send(press("g:human"));
    const note = String(noteAbout("просит администратора").text);
    answer = (m) => (m === "copyMessage" ? refuse(403, "Forbidden: bot was blocked") : null);
    calls = [];
    await b.send(reply(note));
    expect(textsTo(SELLER)[0]).toContain("Не отправлено");
    answer = (m) => (m === "copyMessage" ? refuse(502, "Bad Gateway") : null);
    calls = [];
    await b.send(reply(note));
    expect(calls.filter((c) => c.method === "copyMessage")).toHaveLength(1);
    expect(textsTo(SELLER)[0]).toContain("Неизвестно");
  });

  it("голосовое клиента продавец получает как есть, а не словами «прислал файл»", async () => {
    const b = bot(shop());
    await b.send(say("/start"));
    await b.send(press("g:human"));
    calls = [];
    await b.send(message({ message_id: 44, voice: { file_id: "v" } }));
    expect(calls[0]).toEqual({
      method: "copyMessage",
      p: expect.objectContaining({
        chat_id: String(SELLER),
        from_chat_id: String(BUYER),
        message_id: 44,
      }),
    });
    expect(textsTo(SELLER).at(-1)).toContain(`[#c:${BUYER}]`);
  });

  it("продавец возвращает клиента боту кнопкой", async () => {
    const b = bot(shop());
    await b.send(say("/start"));
    await b.send(press("g:human"));
    calls = [];
    await b.send(press(`own:bot:${BUYER}`, SELLER));
    expect(textsTo(BUYER)).toContain("Меню");
    calls = [];
    await b.send(press(`own:bot:${BUYER}`, SELLER));
    expect(textsTo(BUYER)).toEqual([]);
  });

  it("кнопки и опрос работают и после звонка человеку: нажал, значит вернулся к боту", async () => {
    const b = bot(shop());
    await b.send(say("/start"));
    await b.send(press("g:human"));
    calls = [];
    await b.send(press("g:name"));
    expect(textsTo(BUYER)).toEqual(["Как вас зовут?"]);
    await b.send(press("g:human"));
    calls = [];
    await b.send(press("p:name:1"));
    expect(textsTo(BUYER)[0]).toContain("администратор");
  });
});

describe("проба черновика по проверочной ссылке", () => {
  const live = () => flow({ a: { type: "message", text: ru("Запущенный"), next: "done" } });
  const trial = (draft: BotSpec, over: { published?: boolean; until?: string } = {}) => {
    const b = bot(live());
    const s = b.ctx.tenant.settings as Record<string, unknown>;
    s.builder_test = { token: "abc", until: over.until ?? "2099-01-01T00:00:00Z" };
    if (over.published === false) delete s.builder;
    (b.ctx.db as unknown as ReturnType<typeof fakeDb>).tables.app_settings!.push({
      bot_id: b.ctx.tenant.id,
      key: "builder_draft",
      value: JSON.stringify({ rev: 1, draft: { built: { spec: draft } } }),
    });
    return b;
  };
  const draft = () => flow({ a: { type: "message", text: ru("Черновик"), next: "done" } });

  it("вошедший говорит с черновиком, остальные с запущенным, /exit возвращает обратно", async () => {
    const b = trial(draft());
    await b.send(say("/start test_abc"));
    expect(textsTo(BUYER)[0]).toContain("проба черновика");
    expect(textsTo(BUYER)).toContain("Черновик");
    await b.send({
      message: { message_id: 2, chat: { id: 6, type: "private" }, from: { id: 6 }, text: "/start" },
    } as never);
    expect(textsTo(6)).toContain("Запущенный");
    calls = [];
    await b.send(say("/start"));
    expect(textsTo(BUYER)).toContain("Черновик");
    await b.send(say("/exit"));
    calls = [];
    await b.send(say("/start"));
    expect(textsTo(BUYER)).toContain("Запущенный");
  });

  it("работает и до первого запуска", async () => {
    await trial(draft(), { published: false }).send(say("/start test_abc"));
    expect(textsTo(BUYER)).toContain("Черновик");
    expect(reported).toEqual([]);
  });

  it("чужой код и просроченная ссылка черновик не открывают", async () => {
    await trial(draft()).send(say("/start test_other"));
    expect(textsTo(BUYER)).toEqual([expect.stringContaining("больше не действует")]);
    calls = [];
    await trial(draft(), { until: "2020-01-01T00:00:00Z" }).send(say("/start test_abc"));
    expect(textsTo(BUYER)).not.toContain("Черновик");
  });

  it("оплата понарошку: настоящего счёта и приглашения в канал нет, повтор не удваивает", async () => {
    const b = trial(clubSpec());
    await b.send(say("/start test_abc"));
    await b.send(press("g:bill"));
    const markup = to(BUYER)
      .map(
        (c) => c.p.reply_markup as { inline_keyboard?: Array<Array<{ callback_data?: string }>> },
      )
      .flatMap((m) => m?.inline_keyboard?.flat() ?? []);
    const pay = markup.find((x) => x.callback_data?.startsWith("tpay:"))?.callback_data;
    expect(pay).toBe("tpay:1:250:XTR");
    await b.send(press(pay!));
    await b.send(press(pay!));
    expect(calls.map((c) => c.method)).not.toContain("sendInvoice");
    expect(calls.map((c) => c.method)).not.toContain("createChatInviteLink");
    expect(textsTo(BUYER).filter((t) => t === "Добро пожаловать!")).toHaveLength(1);
    expect(await store.listRecords("payments", { offset: 0, limit: 9 })).toEqual([]);
    expect(await store.listRecords("test:payments", { offset: 0, limit: 9 })).toHaveLength(1);
  });

  it("записка продавцу помечена, кнопка под ней не трогает живого клиента", async () => {
    const b = trial(
      flow({
        a: { type: "message", text: ru("Меню"), buttons: [{ text: ru("Человек"), go: "h" }] },
        h: { type: "handoff", text: ru("Зову человека") },
      }),
    );
    await b.send(say("/start test_abc"));
    await b.send(press("g:h"));
    const note = to(SELLER).at(-1)!;
    expect(note.p.text).toContain("Проба черновика");
    expect(note.p.text).toContain(`[#t:${BUYER}]`);
    const data = (
      note.p.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }
    ).inline_keyboard[0]![0]!.callback_data;
    expect(data).toBe(`own:t:bot:${BUYER}`);
    await b.send(press(data, SELLER));
    expect((await store.getConversation(`test:${BUYER}`))!.mode).toBe("bot");
  });

  it("напоминание черновика уходит один раз и запущенным ботом не разбирается", async () => {
    const b = trial(flow({ a: { type: "message", text: ru("Напоминаем"), next: "done" } }));
    await b.send(say("/start test_abc"));
    calls = [];
    await store.putJob({
      key: "test:k",
      chatId: "test:5",
      step: "a",
      at: "2026-01-01T00:00:00.000Z",
    });
    await runBuilderJobsFor(b.ctx, b.api, 1);
    expect(calls).toEqual([]);
    await Promise.all([1, 2].map(() => runTestJobsFor(b.ctx, b.api)));
    expect(textsTo(BUYER)).toEqual(["Напоминаем", "Готово"]);
  });
});

describe("вопрос к ИИ", () => {
  const ru = (text: string) => ({ ru: text });
  const spec = {
    specVersion: 1,
    bot: { name: "Пекарня", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    ai: { hear: true },
    start: "ai",
    steps: {
      ai: {
        type: "block",
        block: "ai.answer",
        params: { text: ru("Спрашивайте"), facts: "Работаем с 9:00" },
        next: "bye",
        onFail: "bye",
      },
      bye: { type: "end", text: ru("Пока") },
    },
  } as unknown as BotSpec;
  const texts = () => calls.filter((c) => c.method === "sendMessage").map((c) => String(c.p.text));

  it("текст: «печатает…», затем ответ клиенту", async () => {
    asked.length = 0;
    const { send } = bot(spec);
    await send(say("/start"));
    await send(say("Когда открываетесь?"));
    expect(asked).toMatchObject([{ job: "answer", question: "Когда открываетесь?", chatId: "5" }]);
    expect(calls.some((c) => c.method === "sendChatAction" && c.p.action === "typing")).toBe(true);
    expect(texts().at(-1)).toContain("Работаем с 9:00");
  });

  it("голосовое: скачано, распознано и отвечено, токен в журнал не попал", async () => {
    asked.length = 0;
    const plain = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (String(url).includes("/file/bot")) return new Response(new Uint8Array(7));
      if (String(url).endsWith("/getFile"))
        return Response.json({ ok: true, result: { file_path: "voice/1.oga", file_size: 7 } });
      return plain(url, init);
    });
    const { send } = bot(spec);
    await send(say("/start"));
    await send(message({ voice: { file_id: "v1", duration: 3 } }));
    expect(asked).toMatchObject([
      { job: "hear", file: "v1", seconds: 3 },
      { job: "answer", question: "до скольки oga 7" },
    ]);
    expect(texts().at(-1)).toContain("Работаем с 9:00");
    expect(reported).toEqual([]);
  });
});
