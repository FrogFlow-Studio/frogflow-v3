import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Маршрут Telegram берёт настройки магазина из базы на каждое обновление, а не из
 * памяти на минуту: продавец сохранил «Внешний вид бота» на другом сервере, и
 * /start через полминуты уже отвечает по-новому (AATeach, 27.12.2026).
 */
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
}));
vi.mock("@/config/env", () => ({
  env: () => ({ WEBHOOK_SECRET: "s", TELEGRAM_API_BASE: "x" }),
}));
vi.mock("@/channels/telegram/secret", () => ({ verifyTelegramWebhookHeader: () => true }));
vi.mock("@/lib/background", () => ({ runInBackground: async (t: () => Promise<void>) => t() }));
vi.mock("@/channels/telegram/dedupe", () => ({ claimTelegramUpdate: async () => true }));
vi.mock("@/channels/telegram/inbound-limit", () => ({ telegramInboundAllowed: async () => true }));
vi.mock("@/channels/telegram/api", () => ({ telegramApi: () => ({}) }));
vi.mock("@/core/secrets/vault", () => ({
  decryptSecret: () => "t",
  isEncryptedSecret: () => true,
}));

const BOT = "11111111-1111-1111-1111-111111111111";
type Row = Record<string, unknown>;
let rows: Row[] = [];
let rowReadFails = false;
vi.mock("@/core/db/client.server", () => ({
  tenantDb: () => ({}),
  serviceDb: () => ({
    from: () => {
      let id: string | null = null;
      const live = () => rows.filter((r) => !r.archived_at && (id === null || r.id === id));
      const q = {
        select: () => q,
        is: () => q,
        order: () => q,
        range: () => q,
        eq: (_c: string, v: string) => ((id = v), q),
        maybeSingle: async () =>
          rowReadFails
            ? { data: null, error: { message: "сбой" } }
            : { data: structuredClone(live()[0] ?? null), error: null },
        then: (ok: (v: unknown) => unknown) => ok({ data: structuredClone(live()), error: null }),
      };
      return q;
    },
  }),
}));

const seen: (string[] | undefined)[] = [];
vi.mock("@/channels/telegram/handle-update", () => ({
  handleTelegramUpdate: async (c: {
    tenant: { settings: { bot_look?: { languages?: string[] } } };
  }) => {
    seen.push(c.tenant.settings.bot_look?.languages);
  },
}));

const { Route } = await import("@/routes/api/telegram.$botId");
const { invalidateTenantDirectory } = await import("@/core/tenant/resolve.server");
type Post = (a: { request: Request; params: { botId: string } }) => Promise<Response>;
const post = (Route as unknown as { options: { server: { handlers: { POST: Post } } } }).options
  .server.handlers.POST;
const start = () =>
  post({
    request: new Request("https://app.test/api/telegram/x", {
      method: "POST",
      body: JSON.stringify({ update_id: 1, message: { text: "/start" } }),
    }),
    params: { botId: BOT },
  });
const shop = (languages: string[], extra: Row = {}): Row => ({
  id: BOT,
  bot_name: "Лавка",
  status: "active",
  vertical: "digital",
  modules: {},
  settings: { served_by: "v2", bot_look: { languages } },
  bot_token: "enc",
  archived_at: null,
  ...extra,
});

beforeEach(() => {
  seen.length = 0;
  rowReadFails = false;
  invalidateTenantDirectory();
  rows = [shop(["ru"])];
});

describe("маршрут Telegram и свежие настройки", () => {
  it("правка, сохранённая на другом сервере, видна следующему же /start", async () => {
    await start();
    rows = [shop(["ru", "kk"])];
    await start();
    expect(seen).toEqual([["ru"], ["ru", "kk"]]);
  });

  it("база не ответила на чтение магазина: бот отвечает по настройкам из памяти", async () => {
    rowReadFails = true;
    expect((await start()).status).toBe(200);
    expect(seen).toEqual([["ru"]]);
  });

  it("магазин в архиве: бот молчит, хотя в памяти магазин ещё есть", async () => {
    await start();
    rows = [shop(["ru"], { archived_at: "2026-12-27T00:00:00Z" })];
    expect((await start()).status).toBe(200);
    expect(seen).toHaveLength(1);
  });
});
