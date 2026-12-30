import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import { fakeDb, type FakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { userKey } from "@/core/customers/customers";
import { handleTelegramUpdate } from "./handle-update";
import { COPY } from "./copy";
import type { TelegramApi } from "./api";

/**
 * Текстовый поиск в Telegram при включённом умном поиске сначала зовёт модель.
 * Срыв вызова, отказ квоты и выключенный поиск оставляют поиск по словам.
 */
const smart = vi.hoisted(() => ({
  enabled: vi.fn(async (..._args: unknown[]) => true),
  quota: vi.fn(async (..._args: unknown[]) => true),
  ids: vi.fn(async (..._args: unknown[]): Promise<string[] | null> => null),
}));
vi.mock("@/core/search/smart.server", async (orig) => {
  const real = await orig<typeof import("@/core/search/smart.server")>();
  return {
    ...real,
    smartSearchEnabled: (...args: unknown[]) => smart.enabled(...args),
    consumeQuota: (...args: unknown[]) => smart.quota(...args),
    smartSearchProductIds: (...args: unknown[]) => smart.ids(...args),
  };
});

const TG = 42;
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const WORD = uid(1);
const MODEL = uid(2);

const product = (id: string, name: string) => ({
  id,
  bot_id: "bot-1",
  name,
  keywords: null,
  description: "",
  price: 1000,
  currency: "KZT",
  country_prices: {},
  is_active: true,
  sort_order: 1,
  fulfillment_kind: "physical",
  stock_quantity: 5,
  category_ids: [],
  rating_count: 0,
  rating_avg: 0,
  created_at: "2026-01-01T00:00:00Z",
  product_images: [],
  product_variants: [],
  product_material_files: [],
});

function bot(mode?: string) {
  const db: FakeDb = fakeDb();
  db.tables.bot_users = [
    {
      id: "u-1",
      user_key: userKey("telegram", TG),
      platform: "telegram",
      telegram_id: TG,
      opt_out: false,
      state: { locale: "ru", ...(mode ? { mode } : {}) },
    },
  ];
  db.tables.products = [product(WORD, "Прописи цифры"), product(MODEL, "Тетрадь в клетку")];
  db.tables.product_variants = [];
  db.tables.categories = [];
  const ctx = {
    tenant: {
      id: "bot-1",
      status: "active",
      vertical: "digital",
      modules: { smart_search: true },
      settings: { default_locale: "ru" },
    },
    db,
    appUrl: "https://app.test",
    timezone: "Asia/Almaty",
  } as unknown as TenantContext;
  const calls: Array<[string, Record<string, unknown>]> = [];
  const api = {
    call: vi.fn(async (method: string, payload: Record<string, unknown> = {}) => {
      calls.push([method, payload]);
      return { ok: true, result: {} };
    }),
  } as unknown as TelegramApi;
  const say = (text: string) =>
    handleTelegramUpdate(ctx, api, {
      update_id: 1,
      message: {
        message_id: 1,
        date: 0,
        chat: { id: TG, type: "private" },
        from: { id: TG, is_bot: false, first_name: "A" },
        text,
      },
    } as never);
  const last = () => calls.filter(([m]) => m === "sendMessage").at(-1)![1];
  const buttons = () =>
    (
      (last().reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] })
        ?.inline_keyboard ?? []
    ).flat();
  const texts = () => calls.map(([, p]) => JSON.stringify(p));
  return { say, last, buttons, texts };
}

beforeEach(() => {
  setEnvForTests({});
  smart.enabled.mockReset().mockResolvedValue(true);
  smart.quota.mockReset().mockResolvedValue(true);
  smart.ids.mockReset().mockResolvedValue([MODEL]);
});
afterEach(() => setEnvForTests(undefined));

describe("текстовый поиск в Telegram зовёт модель первой", () => {
  it("включённый магазин: свободный текст зовёт модель, покупатель видит её товар, а не поиск по словам", async () => {
    const b = bot();
    await b.say("прописи");
    expect(smart.ids).toHaveBeenCalledWith(expect.anything(), "прописи");
    expect(smart.quota).toHaveBeenCalled();
    expect(b.buttons().map((x) => x.text)).toEqual(["Тетрадь в клетку"]);
    expect(b.buttons()[0]!.callback_data).toBe(`prod:${MODEL}`);
    expect(String(b.last().text)).toBe(COPY.ru.smartSearchResults("прописи", 1));
  });

  it("в режиме «Поиск» тоже сначала модель", async () => {
    const b = bot("search");
    await b.say("прописи");
    expect(smart.ids).toHaveBeenCalledWith(expect.anything(), "прописи");
    expect(b.texts().join("\n")).toContain("Тетрадь в клетку");
    expect(b.texts().join("\n")).not.toContain("Прописи цифры");
  });

  it("сорвавшийся вызов отдаёт поиск по словам", async () => {
    smart.ids.mockResolvedValue(null);
    const b = bot();
    await b.say("прописи");
    expect(smart.ids).toHaveBeenCalled();
    expect(b.buttons().map((x) => x.text)).toEqual(["Прописи цифры"]);
    expect(String(b.last().text)).toBe(COPY.ru.searchResults("прописи", 1));
  });

  it("квота отказала — модель не зовётся, остаётся поиск по словам", async () => {
    smart.quota.mockResolvedValue(false);
    const b = bot();
    await b.say("прописи");
    expect(smart.ids).not.toHaveBeenCalled();
    expect(b.buttons().map((x) => x.text)).toEqual(["Прописи цифры"]);
  });

  it("поиск выключен — модель не зовётся, работает поиск по словам", async () => {
    smart.enabled.mockResolvedValue(false);
    const b = bot();
    await b.say("прописи");
    expect(smart.quota).not.toHaveBeenCalled();
    expect(smart.ids).not.toHaveBeenCalled();
    expect(b.buttons().map((x) => x.text)).toEqual(["Прописи цифры"]);
  });

  it("слово «каталог» не становится поиском", async () => {
    const b = bot();
    await b.say("каталог");
    expect(smart.ids).not.toHaveBeenCalled();
  });
});
