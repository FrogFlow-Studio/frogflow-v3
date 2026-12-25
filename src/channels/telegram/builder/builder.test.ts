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
const { handleTelegramUpdate } = await import("../handle-update");
const { runBuilderJobsFor } = await import("./handle.server");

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
