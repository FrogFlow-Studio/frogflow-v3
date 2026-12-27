import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../../tests/fake-db";
import { setEnvForTests } from "@/config/env";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { CONFIG_KEY, materialsKey } from "@/core/grade-subs/store.server";
import type { TelegramApi } from "../api";

/**
 * «Подписки по классам» в боте настоящим путём: обновление Telegram → ядро →
 * ответ. База — подставная, хранилище — подписанная ссылка, Telegram — запись
 * вызовов. Проверяется видимое: какие кнопки и файлы получил покупатель.
 */
vi.mock("@/core/db/client.server", () => ({
  serviceDb: () => ({
    storage: {
      from: () => ({
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://storage.test/${path}?token=x` },
          error: null,
        }),
      }),
    },
  }),
}));
const { handleTelegramUpdate } = await import("../handle-update");

const T = "11111111-2222-3333-4444-555555555555";
const BUYER = 501;
const P_WEEK = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
const P_MONTH = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002";
const P_Q = "aaaaaaaa-bbbb-4ccc-8ddd-000000000003";
const FILE = `${T}/0123456789abcdef01234567.pdf`;

/** Среда недели 2 третьей четверти (13:00 по Алматы). */
const WEEK2_WED = Date.parse("2027-01-20T08:00:00Z");

const CONFIG = {
  openTime: "08:00",
  quarters: [{ id: "q3", title: "3 четверть", start: "2027-01-11", weeks: 10, holidays: [6] }],
  classes: [
    {
      id: "c1",
      title: "1 класс",
      open: true,
      subjects: [
        { id: "math", title: "Математика" },
        { id: "rus", title: "Русский язык" },
      ],
      products: { week: P_WEEK, month: P_MONTH, quarter: P_Q },
    },
    { id: "c2", title: "2 класс", open: false, subjects: [], products: {} },
  ],
};

beforeAll(() => setEnvForTests({}));
afterAll(() => setEnvForTests(undefined));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function shop(opts: { on?: boolean; orderStatus?: string } = {}) {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings = [
    { bot_id: T, key: CONFIG_KEY, value: JSON.stringify(CONFIG) },
    {
      bot_id: T,
      key: materialsKey("c1", "math", "q3:2"),
      value: JSON.stringify({
        files: [
          { path: FILE, name: "Сложение до 20.pdf", size: 1000 },
          // Чужой ключ хранилища в записи — не отдаётся.
          { path: "other-bot/0123456789abcdef01234567.pdf", name: "чужой.pdf", size: 1 },
        ],
        links: [{ title: "Видеоразбор", url: "https://youtu.be/abc" }],
      }),
    },
  ];
  db.tables.orders = [
    {
      id: 7,
      bot_id: T,
      status: opts.orderStatus ?? "delivered",
      telegram_id: BUYER,
      created_at: "2027-01-19T06:00:00Z",
    },
  ];
  db.tables.order_items = [{ id: "it-1", bot_id: T, order_id: 7, product_id: P_WEEK }];
  db.tables.bot_users = [];
  db.tables.products = [];
  const ctx = {
    tenant: {
      id: T,
      name: "AATeach · Подписки",
      status: "active",
      vertical: "courses",
      modules: {},
      settings: {
        default_locale: "ru",
        slug: "aat-subs",
        ...(opts.on === false ? {} : { grade_subs: true }),
      },
    },
    db,
    appUrl: "https://app.test",
    timezone: "Asia/Almaty",
  } as unknown as TenantContext;
  const calls: Array<[string, Record<string, unknown>]> = [];
  const api = {
    call: vi.fn(async (method: string, payload: Record<string, unknown> = {}) => {
      calls.push([method, payload]);
      return { ok: method !== "editMessageText", result: {} };
    }),
  } as unknown as TelegramApi;
  const sent = (method = "sendMessage") =>
    calls.filter(([m]) => m === method).map(([, p]) => p as Record<string, unknown>);
  return { ctx, api, sent };
}

type Kb = { inline_keyboard: Array<Array<{ text: string; callback_data?: string }>> };
const buttons = (m: Record<string, unknown> | undefined) =>
  ((m?.reply_markup as Kb | undefined)?.inline_keyboard ?? []).flat().map((b) => b.text);
const callbacks = (m: Record<string, unknown> | undefined) =>
  ((m?.reply_markup as Kb | undefined)?.inline_keyboard ?? []).flat().map((b) => b.callback_data);

const start = (n = 1) =>
  ({
    update_id: n,
    message: {
      message_id: n,
      date: 0,
      chat: { id: BUYER, type: "private" },
      from: { id: BUYER, is_bot: false, first_name: "Мама" },
      text: "/start",
    },
  }) as never;
const press = (data: string, n = 50) =>
  ({
    update_id: n,
    callback_query: {
      id: `cq${n}`,
      from: { id: BUYER, is_bot: false, first_name: "Мама" },
      data,
      message: { message_id: n, chat: { id: BUYER } },
    },
  }) as never;

function at(t: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(t);
}

describe("бот подписок по классам", () => {
  it("/start показывает классы: оплаченный — со сроком, закрытый — «скоро»", async () => {
    at(WEEK2_WED);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, start());
    const home = s.sent().at(-1);
    expect(home?.text).toBe("Материалы по неделям. Выберите класс:");
    // Неделя 2 оплачена: срок до воскресенья 24 января включительно.
    expect(buttons(home)).toEqual(["1 класс · до 24 января", "2 класс · скоро"]);
  });

  it("класс: срок, что откроется при продлении, предметы и покупка через карточку товара", async () => {
    at(WEEK2_WED);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:c:c1"));
    const screen = s.sent().at(-1)!;
    expect(screen.text).toContain("Подписка до 24 января включительно.");
    // Продление продолжает после оплаченной недели 2.
    expect(screen.text).toContain("• Неделя: неделя 3");
    // Месяц = 4 учебные недели: 3, 4, 5 и 7 (6 — каникулы).
    expect(screen.text).toContain("• Месяц: недели 3–7");
    expect(screen.text).toContain("• Четверть: недели 1–10");
    expect(callbacks(screen)).toEqual([
      "gs:s:c1:math",
      "gs:s:c1:rus",
      `prod:${P_WEEK}`,
      `prod:${P_MONTH}`,
      `prod:${P_Q}`,
      "gs:h",
    ]);
  });

  it("предмет: недели четверти с состоянием", async () => {
    at(WEEK2_WED);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:s:c1:math"));
    const labels = buttons(s.sent().at(-1));
    expect(labels[0]).toBe("Неделя 1 · 11–15 янв. · 🔒");
    expect(labels[1]).toBe("Неделя 2 · 18–22 янв. · открыта");
    expect(labels[5]).toMatch(/^Неделя 6 .* · каникулы$/);
  });

  it("открытая оплаченная неделя: файл документом и ссылка; чужой файл не уходит", async () => {
    at(WEEK2_WED);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 200, headers: { "content-length": "1000" } })),
    );
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:2"));
    const docs = s.sent("sendDocument");
    expect(docs).toHaveLength(1);
    expect(String(docs[0]!.document)).toContain(FILE);
    expect(String(docs[0]!.caption)).toBe("Математика · неделя 2");
    expect(s.sent().some((m) => String(m.text).includes("https://youtu.be/abc"))).toBe(true);
  });

  it("неоплаченная неделя не выдаётся", async () => {
    at(WEEK2_WED);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:3"));
    expect(s.sent("sendDocument")).toHaveLength(0);
    expect(s.sent().at(-1)?.text).toBe(
      "Эта неделя не входит в подписку. Продлите её, чтобы открыть.",
    );
  });

  it("чек ещё не подтверждён — неделя закрыта", async () => {
    at(WEEK2_WED);
    const s = shop({ orderStatus: "awaiting_confirmation" });
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:2"));
    expect(s.sent("sendDocument")).toHaveLength(0);
    expect(s.sent().at(-1)?.text).toContain("не входит в подписку");
  });

  it("без флажка модуля магазин не отвечает меню классов", async () => {
    at(WEEK2_WED);
    const s = shop({ on: false });
    await handleTelegramUpdate(s.ctx, s.api, start());
    expect(s.sent().some((m) => m.text === "Материалы по неделям. Выберите класс:")).toBe(false);
  });
});
