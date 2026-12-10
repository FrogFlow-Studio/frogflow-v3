import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import { fakeDb, type FakeDb } from "../../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Customer } from "@/core/customers/customers";
import type { ZernioTransport } from "../api.server";
import type { ParsedZernioMessage } from "../message";
import { handleShopMessage } from "../shop.server";

/**
 * Поиск каталога в Direct и WhatsApp (номер товара через searchProducts)
 * при включённом умном поиске сначала зовёт модель. Свободная реплика и выбор
 * из уже показанного списка поиском не становятся.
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

const BOT = "00000000-0000-4000-8000-0000000000d1";
const WORD = "00000000-0000-4000-8000-0000000000a1";
const MODEL = "00000000-0000-4000-8000-0000000000a2";

function product(id: string, name: string) {
  return {
    id,
    bot_id: BOT,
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
  };
}

function setup() {
  const db: FakeDb = fakeDb();
  db.tables.bot_users = [
    { id: "u1", bot_id: BOT, user_key: "ig_1", state: { locale: "ru", country_code: "KZ" } },
  ];
  db.tables.products = [product(WORD, "018. Прописи"), product(MODEL, "Тетрадь в клетку")];
  db.tables.product_variants = [];
  db.tables.categories = [];
  db.tables.payment_methods = [];
  db.tables.app_settings = [];
  const ctx = {
    tenant: {
      id: BOT,
      status: "active",
      vertical: "digital",
      modules: { smart_search: true, dm_shop: true },
      settings: { default_locale: "ru" },
    },
    db,
    appUrl: "https://app.test",
    timezone: "Asia/Almaty",
  } as unknown as TenantContext;
  const sent: string[] = [];
  const transport: ZernioTransport = {
    send: vi.fn(async (_c: string, _a: string, text: string) => {
      sent.push(text);
      return { ok: true };
    }),
    tail: vi.fn(async () => []),
    download: vi.fn(async () => null),
    mailReady: () => false,
  };
  const customer: Customer = {
    userKey: "ig_1",
    platform: "instagram",
    telegramId: -1,
    username: null,
    firstName: "Покупатель",
    lastName: null,
    languageCode: null,
    contactPhone: null,
    email: null,
    loyaltyPoints: 0,
    state: { locale: "ru", country_code: "KZ" },
    zernioConversationId: "conv-1",
    zernioAccountId: "acc-1",
  };
  const say = (text: string, state?: Customer["state"]) => {
    if (state) customer.state = { ...customer.state, ...state };
    const msg: ParsedZernioMessage = {
      conversationId: "conv-1",
      accountId: "acc-1",
      platform: "instagram",
      senderId: "1",
      senderUsername: "",
      senderName: "Покупатель",
      senderPhone: "",
      text,
      metadata: {},
      postbackPayload: null,
      nativeOrder: null,
      platformMessageId: null,
      attachments: [],
      mediaWithoutUrl: false,
      storyId: null,
      storyMediaUrl: null,
      storyCaption: null,
      outgoing: false,
    };
    return handleShopMessage(ctx, customer, msg, transport);
  };
  return { say, sent, db };
}

beforeEach(() => {
  setEnvForTests({});
  smart.enabled.mockReset().mockResolvedValue(true);
  smart.quota.mockReset().mockResolvedValue(true);
  smart.ids.mockReset().mockResolvedValue([MODEL]);
});
afterEach(() => setEnvForTests(undefined));

describe("поиск каталога в Direct зовёт модель первой", () => {
  it("включённый магазин: номер зовёт модель, покупатель видит её товар", async () => {
    const { say, sent } = setup();
    const r = await say("018");
    expect(r.outcome).toBe("handled");
    expect(smart.ids).toHaveBeenCalledWith(expect.anything(), "18");
    expect(sent.join("\n")).toContain("Тетрадь в клетку");
    expect(sent.join("\n")).not.toContain("018. Прописи");
  });

  it("сорвавшийся вызов отдаёт товар по номеру", async () => {
    smart.ids.mockResolvedValue(null);
    const { say, sent } = setup();
    const r = await say("018");
    expect(r.outcome).toBe("handled");
    expect(smart.ids).toHaveBeenCalled();
    expect(sent.join("\n")).toContain("018. Прописи");
  });

  it("квота отказала — модель не зовётся, находится товар по номеру", async () => {
    smart.quota.mockResolvedValue(false);
    const { say, sent } = setup();
    await say("018");
    expect(smart.ids).not.toHaveBeenCalled();
    expect(sent.join("\n")).toContain("018. Прописи");
  });

  it("поиск выключен — модель не зовётся", async () => {
    smart.enabled.mockResolvedValue(false);
    const { say, sent } = setup();
    await say("018");
    expect(smart.quota).not.toHaveBeenCalled();
    expect(smart.ids).not.toHaveBeenCalled();
    expect(sent.join("\n")).toContain("018. Прописи");
  });

  it("свободная реплика и номер из показанного списка — не поиск", async () => {
    const { say, sent } = setup();
    await say("прописи");
    expect(smart.ids).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    smart.ids.mockClear();
    await say("1", {
      direct: {
        list: { kind: "products", ids: [WORD], at: new Date().toISOString() },
        last_reply_at: new Date().toISOString(),
      },
    });
    expect(smart.ids).not.toHaveBeenCalled();
    expect(sent.join("\n")).toContain("018. Прописи");
  });
});
