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

function shop(
  opts: {
    on?: boolean;
    orderStatus?: string;
    orderAt?: string;
    protect?: boolean;
    extra?: Array<{ key: string; value: string }>;
  } = {},
) {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings = [
    { bot_id: T, key: CONFIG_KEY, value: JSON.stringify({ ...CONFIG, protect: opts.protect }) },
    ...(opts.extra ?? []).map((r) => ({ bot_id: T, ...r })),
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
      created_at: opts.orderAt ?? "2027-01-19T06:00:00Z",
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
  /** Ответ Telegram на отправку документа: file_id «старого» бота не принимается. */
  let fileSeq = 0;
  const api = {
    call: vi.fn(async (method: string, payload: Record<string, unknown> = {}) => {
      calls.push([method, payload]);
      if (method === "sendDocument" && payload.document === "FID-STALE")
        return { ok: false, error_code: 400, description: "Bad Request: wrong file identifier" };
      if (method === "sendDocument")
        return { ok: true, result: { document: { file_id: `FID-${++fileSeq}` } } };
      return { ok: method !== "editMessageText", result: {} };
    }),
  } as unknown as TelegramApi;
  const sent = (method = "sendMessage") =>
    calls.filter(([m]) => m === method).map(([, p]) => p as Record<string, unknown>);
  return { ctx, api, sent, db };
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

  it("класс: срок, что откроется при продлении, быстрая неделя, предметы и покупка в 1 клик", async () => {
    at(WEEK2_WED);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:c:c1"));
    const screen = s.sent().at(-1)!;
    expect(screen.text).toContain("Подписка до 24 января включительно.");
    // Продление продолжает после оплаченной недели 2.
    expect(screen.text).toContain("• Неделя: неделя 3");
    // Месяц = 4 учебные недели: 3, 4, 5 и 7 (6 — каникулы).
    expect(screen.text).toContain("• Месяц: недели 3–7");
    // Четверть показывает только ещё не оплаченные недели (неделя 2 уже куплена).
    expect(screen.text).toContain("• Четверть: неделя 1 + недели 3–10");
    expect(callbacks(screen)).toEqual([
      "gs:t:c1",
      "gs:k:c1:q3:2",
      "gs:s:c1:math",
      "gs:s:c1:rus",
      "gs:b:c1:week",
      "gs:b:c1:month",
      "gs:b:c1:quarter",
      "gs:h",
    ]);
  });

  it("без подписки кнопки покупки стоят над предметами", async () => {
    at(WEEK2_WED);
    const s = shop({ orderStatus: "awaiting_confirmation" });
    await handleTelegramUpdate(s.ctx, s.api, press("gs:c:c1"));
    const screen = s.sent().at(-1)!;
    expect(screen.text).toContain("Подписки пока нет.");
    expect(buttons(screen).slice(0, 3)).toEqual([
      "Купить неделю",
      "Купить месяц",
      "Купить четверть",
    ]);
    expect(callbacks(screen).slice(3)).toEqual(["gs:s:c1:math", "gs:s:c1:rus", "gs:h"]);
  });

  it("предмет: недели четверти с состоянием и числом файлов", async () => {
    at(WEEK2_WED);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:s:c1:math"));
    const labels = buttons(s.sent().at(-1));
    expect(labels[0]).toBe("🔒 Неделя 1 · 11–15 янв.");
    // Идущая неделя отмечена «сейчас» и показывает число материалов.
    expect(labels[1]).toBe("✅ Неделя 2 · 18–22 янв. · сейчас · 3 ф.");
    expect(labels[2]).toBe("🔒 Неделя 3 · 25–29 янв.");
    expect(labels[5]).toMatch(/^🌴 Неделя 6 .* · каникулы$/);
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
    expect(docs[0]!.protect_content).toBeUndefined();
    // Ссылка — кнопкой с её названием, без «скачать файл».
    const link = s.sent().find((m) => String(m.text).includes("Математика · неделя 2"))!;
    expect(link.text).toBe("🔗 <b>Математика · неделя 2</b>");
    expect(link.reply_markup).toEqual({
      inline_keyboard: [[{ text: "Видеоразбор", url: "https://youtu.be/abc" }]],
    });
  });

  it("второй раз файл уходит по file_id Telegram, без хранилища", async () => {
    at(WEEK2_WED);
    const fetchMock = vi.fn(
      async () => new Response(null, { status: 200, headers: { "content-length": "1000" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:2", 50));
    const firstFetches = fetchMock.mock.calls.length;
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:2", 51));
    const docs = s.sent("sendDocument");
    expect(docs.map((d) => d.document)).toEqual([expect.stringContaining(FILE), "FID-1"]);
    expect(docs[1]!.caption).toBe("Математика · неделя 2");
    expect(fetchMock.mock.calls.length).toBe(firstFetches);
  });

  it("file_id не принят (бота сменили) — забываем и шлём файл заново", async () => {
    at(WEEK2_WED);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 200, headers: { "content-length": "1000" } })),
    );
    const s = shop({
      extra: [
        { key: `gsub_f:${FILE}`, value: JSON.stringify({ id: "FID-STALE", kind: "document" }) },
      ],
    });
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:2"));
    const docs = s.sent("sendDocument");
    expect(docs.map((d) => d.document)).toEqual(["FID-STALE", expect.stringContaining(FILE)]);
    const cached = (s.db.tables.app_settings as Array<{ key: string; value: string }>).find(
      (r) => r.key === `gsub_f:${FILE}`,
    );
    expect(JSON.parse(cached!.value)).toEqual({ id: "FID-1", kind: "document" });
  });

  it("запрет пересылки: файл и ссылки уходят с protect_content", async () => {
    at(WEEK2_WED);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 200, headers: { "content-length": "1000" } })),
    );
    const s = shop({ protect: true });
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:2"));
    expect(s.sent("sendDocument")[0]!.protect_content).toBe(true);
    const link = s.sent().find((m) => String(m.text).startsWith("🔗"))!;
    expect(link.protect_content).toBe(true);
  });

  it("ссылка из оплаченного заказа ?start=gs_c1 открывает сразу класс", async () => {
    at(WEEK2_WED);
    const s = shop();
    const upd = start() as unknown as { message: { text: string } };
    upd.message.text = "/start gs_c1";
    await handleTelegramUpdate(s.ctx, s.api, upd as never);
    expect(s.sent().at(-1)?.text).toContain("Подписка до 24 января включительно.");
  });

  it("/start снимает отметку «заблокировал бота»", async () => {
    at(WEEK2_WED);
    const s = shop({ extra: [{ key: `gsub_x:${BUYER}`, value: "2027-01-19T00:00:00Z" }] });
    await handleTelegramUpdate(s.ctx, s.api, start());
    const rows = s.db.tables.app_settings as Array<{ key: string }>;
    expect(rows.some((r) => r.key === `gsub_x:${BUYER}`)).toBe(false);
  });

  it("неделя куплена в субботу: открыта уходящая неделя и следующая", async () => {
    // Суббота недели 2 (23 января, 12:00 по Алматы); смотрим в понедельник недели 3.
    at(Date.parse("2027-01-25T05:00:00Z"));
    const s = shop({ orderAt: "2027-01-23T07:00:00Z" });
    await handleTelegramUpdate(s.ctx, s.api, press("gs:s:c1:math"));
    const labels = buttons(s.sent().at(-1));
    expect(labels[1]).toBe("✅ Неделя 2 · 18–22 янв. · 3 ф.");
    // В субботу «сейчас» уже следующая неделя: на неё и готовятся.
    expect(labels[2]).toBe("✅ Неделя 3 · 25–29 янв. · сейчас");
    expect(labels[3]).toMatch(/^🔒 /);
  });

  it("ручная выдача продавца открывает недели, перенос в другой класс закрывает прежний", async () => {
    at(WEEK2_WED);
    const grant = {
      key: `gsub_g:${BUYER}`,
      value: JSON.stringify({
        grants: [
          {
            id: "g1",
            classId: "c1",
            weeks: 2,
            at: WEEK2_WED,
            reason: "компенсация",
            by: "anastasia",
          },
        ],
        moves: [],
      }),
    };
    const s = shop({ extra: [grant] });
    await handleTelegramUpdate(s.ctx, s.api, press("gs:s:c1:math"));
    // Оплачена 2, выдано ещё 2: 3 и 4.
    expect(
      buttons(s.sent().at(-1))
        .slice(1, 5)
        .map((l) => l.split(" ")[0]),
    ).toEqual(["✅", "⏳", "⏳", "🔒"]);

    const moved = shop({
      extra: [
        {
          key: `gsub_g:${BUYER}`,
          value: JSON.stringify({
            grants: [],
            moves: [
              { itemId: "it-1", from: "c1", to: "c2", at: WEEK2_WED, reason: "ошиблись", by: "a" },
            ],
          }),
        },
      ],
    });
    await handleTelegramUpdate(moved.ctx, moved.api, press("gs:w:c1:math:q3:2"));
    expect(moved.sent("sendDocument")).toHaveLength(0);
  });

  it("неоплаченная неделя не выдаётся", async () => {
    at(WEEK2_WED);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:3"));
    expect(s.sent("sendDocument")).toHaveLength(0);
    expect(s.sent().at(-1)?.text).toBe(
      "Эта неделя не входит в подписку. Продлите её, чтобы открыть.",
    );
    // Рядом кнопка «Продлить»: ведёт на экран класса с покупкой.
    expect(callbacks(s.sent().at(-1))).toEqual(["gs:c:c1"]);
  });

  it("прошедшая неоплаченная неделя: продление её не откроет, кнопка ведёт к четверти", async () => {
    at(WEEK2_WED);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:1"));
    expect(s.sent("sendDocument")).toHaveLength(0);
    const last = s.sent().at(-1);
    expect(last?.text).toBe(
      "Эта неделя уже прошла. Прошедшие недели открывает подписка на всю четверть.",
    );
    expect(buttons(last)).toEqual(["Купить четверть"]);
    expect(callbacks(last)).toEqual(["gs:b:c1:quarter"]);
  });

  it("купленная четверть не предлагается повторно (защита от двойной оплаты)", async () => {
    at(WEEK2_WED);
    const s = shop();
    s.db.tables.order_items = [{ id: "it-q", bot_id: T, order_id: 7, product_id: P_Q }];
    await handleTelegramUpdate(s.ctx, s.api, press("gs:c:c1"));
    const screen = s.sent().at(-1)!;
    expect(callbacks(screen)).not.toContain("gs:b:c1:quarter");
    expect(buttons(screen)).not.toContain("Купить четверть");
  });

  it("экран недели gs:k показывает предметы с числом файлов и «Скачать все материалы недели»", async () => {
    at(WEEK2_WED);
    const s = shop();
    await handleTelegramUpdate(s.ctx, s.api, press("gs:k:c1:q3:2"));
    const screen = s.sent().at(-1)!;
    expect(screen.text).toContain("1 класс · Неделя 2");
    expect(callbacks(screen)).toEqual([
      "gs:ka:c1:q3:2",
      "gs:w:c1:math:q3:2",
      "gs:w:c1:rus:q3:2",
      "gs:c:c1",
    ]);
  });

  it("раскладка по дням внутри недели: открывает выбор дня и выдаёт только выбранный день", async () => {
    at(WEEK2_WED);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 200, headers: { "content-length": "1000" } })),
    );
    const s = shop();
    const FILE_TUE = `${T}/fedcba9876543210fedcba98.pdf`;
    s.db.tables.app_settings = [
      ...(s.db.tables.app_settings as Array<{ bot_id: string; key: string; value: string }>).filter(
        (r) => r.key !== materialsKey("c1", "math", "q3:2"),
      ),
      {
        bot_id: T,
        key: materialsKey("c1", "math", "q3:2"),
        value: JSON.stringify({
          files: [
            { path: FILE, name: "Понедельник.pdf", size: 1000, day: 1 },
            { path: FILE_TUE, name: "Вторник.pdf", size: 1000, day: 2 },
          ],
          links: [{ title: "Общая ссылка", url: "https://youtu.be/all" }],
        }),
      },
    ];
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:2", 60));
    const picker = s.sent().at(-1)!;
    expect(picker.text).toContain("Выберите день:");
    expect(callbacks(picker)).toEqual([
      "gs:d:c1:math:q3:2:1",
      "gs:d:c1:math:q3:2:2",
      "gs:d:c1:math:q3:2:0",
      "gs:d:c1:math:q3:2:a",
      "gs:s:c1:math:q3",
    ]);
    await handleTelegramUpdate(s.ctx, s.api, press("gs:d:c1:math:q3:2:2", 61));
    const docs = s.sent("sendDocument");
    expect(docs).toHaveLength(1);
    expect(String(docs[0]!.document)).toContain(FILE_TUE);
    expect(String(docs[0]!.caption)).toContain("Вт");
  });

  it("кнопка нижнего меню «📚 Мои классы» открывает список классов", async () => {
    at(WEEK2_WED);
    const s = shop();
    const tap = {
      update_id: 99,
      message: {
        message_id: 99,
        date: 0,
        chat: { id: BUYER, type: "private" },
        from: { id: BUYER, is_bot: false, first_name: "Мама" },
        text: "📚 Мои классы",
      },
    } as never;
    await handleTelegramUpdate(s.ctx, s.api, tap);
    expect(s.sent().at(-1)?.text).toBe("Материалы по неделям. Выберите класс:");
  });

  it("цены товаров отображаются прямо на кнопках покупки", async () => {
    at(WEEK2_WED);
    const s = shop({ orderStatus: "awaiting_confirmation" });
    s.db.tables.products = [
      {
        id: P_WEEK,
        bot_id: T,
        name: "1 класс — неделя",
        price: 1500,
        currency: "KZT",
        is_active: true,
      },
      {
        id: P_MONTH,
        bot_id: T,
        name: "1 класс — месяц",
        price: 5000,
        currency: "KZT",
        is_active: true,
      },
      {
        id: P_Q,
        bot_id: T,
        name: "1 класс — четверть",
        price: 12000,
        currency: "KZT",
        is_active: true,
      },
    ];
    await handleTelegramUpdate(s.ctx, s.api, press("gs:c:c1"));
    const btns = buttons(s.sent().at(-1)!).slice(0, 3);
    expect(btns[0]).toMatch(/^Купить неделю · 1[\s\u00a0]?500 ₸$/);
    expect(btns[1]).toMatch(/^Купить месяц · 5[\s\u00a0]?000 ₸$/);
    expect(btns[2]).toMatch(/^Купить четверть · 12[\s\u00a0]?000 ₸$/);
  });

  it("чек ещё не подтверждён — неделя закрыта", async () => {
    at(WEEK2_WED);
    const s = shop({ orderStatus: "awaiting_confirmation" });
    await handleTelegramUpdate(s.ctx, s.api, press("gs:w:c1:math:q3:2"));
    expect(s.sent("sendDocument")).toHaveLength(0);
    // Подписки ещё нет (чек не подтверждён) — текст «оформите подписку», не «продлите».
    expect(s.sent().at(-1)?.text).toContain("Эта неделя закрыта");
  });

  it("без флажка модуля магазин не отвечает меню классов", async () => {
    at(WEEK2_WED);
    const s = shop({ on: false });
    await handleTelegramUpdate(s.ctx, s.api, start());
    expect(s.sent().some((m) => m.text === "Материалы по неделям. Выберите класс:")).toBe(false);
  });
});
