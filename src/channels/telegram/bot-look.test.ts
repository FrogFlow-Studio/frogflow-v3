import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type FakeDb } from "../../../tests/fake-db";
import { setEnvForTests } from "@/config/env";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { userKey } from "@/core/customers/customers";
import type { BotLook } from "@/core/bot-look/look";
import { handleTelegramUpdate } from "./handle-update";
import { botCommandNames } from "./commands";
import { COPY } from "./copy";
import type { TelegramApi } from "./api";

/** «Внешний вид бота»: языки и кнопки, которые настроил продавец, доходят до покупателя. */
const TG = 42;
type Markup = {
  keyboard?: Array<Array<{ text: string }>>;
  inline_keyboard?: Array<Array<{ text: string; callback_data?: string; url?: string }>>;
};
type Sent = { text: string; markup: Markup };

function bot(
  look: BotLook | undefined,
  o: { modules?: Record<string, boolean>; locale?: string; settings?: object } = {},
) {
  const db: FakeDb = fakeDb();
  db.tables.bot_users = [
    {
      id: "u-1",
      user_key: userKey("telegram", TG),
      platform: "telegram",
      telegram_id: TG,
      opt_out: false,
      state: o.locale ? { locale: o.locale } : {},
    },
  ];
  db.tables.products = [];
  db.tables.categories = [];
  const tenant = {
    id: "bot-1",
    name: "Лавка",
    status: "active",
    vertical: "digital",
    modules: { multi_language: true, ...o.modules },
    settings: { bot_look: look, ...o.settings },
  };
  const ctx = {
    tenant,
    db,
    appUrl: "https://app.test",
    timezone: "Asia/Almaty",
  } as unknown as TenantContext;
  const sent: Sent[] = [];
  const api = {
    call: vi.fn(async (method: string, p: Record<string, unknown> = {}) => {
      if (method === "sendMessage")
        sent.push({ text: String(p.text), markup: (p.reply_markup ?? {}) as Markup });
      return { ok: true, result: { message_id: 1 } };
    }),
  } as unknown as TelegramApi;
  const from = { id: TG, is_bot: false, first_name: "A" };
  const chat = { id: TG, type: "private" };
  const say = (text: string) =>
    handleTelegramUpdate(ctx, api, {
      update_id: 1,
      message: { message_id: 1, date: 0, chat, from, text },
    } as never);
  const tap = (data: string) =>
    handleTelegramUpdate(ctx, api, {
      update_id: 2,
      callback_query: { id: "c", from, data, message: { message_id: 1, date: 0, chat } },
    } as never);
  const last = () => sent.at(-1)!;
  const menu = () => last().markup.keyboard?.map((r) => r.map((b) => b.text));
  const choices = () =>
    last()
      .markup.inline_keyboard?.flat()
      .map((b) => b.callback_data);
  const locale = () => (db.tables.bot_users![0]!.state as { locale?: string }).locale;
  return { say, tap, sent, last, menu, choices, locale, tenant };
}

beforeEach(() => setEnvForTests({}));
afterEach(() => setEnvForTests(undefined));

describe("языки", () => {
  it("/start и /language предлагают только выбранные языки", async () => {
    const b = bot({ languages: ["kk", "ru"] });
    await b.say("/start");
    expect(b.choices()).toEqual(["locale:kk", "locale:ru"]);
    await b.say("/language");
    expect(b.choices()).toEqual(["locale:kk", "locale:ru"]);
  });
  it("выбран один язык — бот не спрашивает, а сразу здоровается на нём", async () => {
    const b = bot({ languages: ["kk"] });
    await b.say("/start");
    expect(b.locale()).toBe("kk");
    expect(b.menu()!.flat()).toContain(COPY.kk.catalog);
    expect(botCommandNames(b.tenant as never)).not.toContain("language");
  });
  it("старая кнопка убранного языка показывает нынешний выбор", async () => {
    const b = bot({ languages: ["kk", "ru"] }, { locale: "ru" });
    await b.tap("locale:uz");
    expect(b.locale()).toBe("ru");
    expect(b.choices()).toEqual(["locale:kk", "locale:ru"]);
  });
  it("кто выбрал язык раньше, остаётся на нём", async () => {
    const b = bot({ languages: ["kk", "ru"] }, { locale: "uz" });
    await b.say("/cart");
    expect(b.last().text).toBe(COPY.uz.cartEmpty);
  });
  it("без настройки — четыре языка, как раньше", async () => {
    const b = bot(undefined);
    await b.say("/start");
    expect(b.choices()).toHaveLength(4);
  });
});

describe("кнопки меню", () => {
  const look: BotLook = {
    languages: ["ru"],
    menu: {
      rows: [["cart"], ["catalog", "own:adr"]],
      hidden: ["search", "instruction"],
      labels: { cart: { ru: "Моя сумка" } },
      own: [
        {
          id: "adr",
          label: { ru: "Где мы" },
          text: { ru: "Абая, 1 <вход со двора>" },
          url: "https://2gis.kz/x",
        },
      ],
      past: [{ text: "Мешок", key: "cart" }],
    },
  };
  it("покупатель видит меню продавца", async () => {
    const b = bot(look);
    await b.say("/start");
    expect(b.menu()!.slice(0, 2)).toEqual([["Моя сумка"], [COPY.ru.catalog, "Где мы"]]);
    expect(b.menu()!.flat()).not.toContain(COPY.ru.search);
  });
  it("переименованная кнопка работает: новым, прежним и стандартным названием", async () => {
    const b = bot(look, { locale: "ru" });
    for (const text of ["Моя сумка", "Мешок", COPY.ru.cart]) {
      await b.say(text);
      expect(b.last().text, text).toBe(COPY.ru.cartEmpty);
    }
  });
  it("своя кнопка отвечает текстом продавца и кнопкой-ссылкой", async () => {
    const b = bot(look, { locale: "ru" });
    await b.say("Где мы");
    expect(b.last().text).toBe("Абая, 1 &lt;вход со двора&gt;");
    expect(b.last().markup.inline_keyboard).toEqual([
      [{ text: "Где мы", url: "https://2gis.kz/x" }],
    ]);
  });
  it("удалённая своя кнопка со старой клавиатуры — свежее меню", async () => {
    const b = bot({ menu: { past: [{ text: "Акция", key: "own:old" }] } }, { locale: "ru" });
    await b.say("Акция");
    expect(b.menu()!.flat()).toContain(COPY.ru.catalog);
    expect(b.sent).toHaveLength(1);
  });
});
