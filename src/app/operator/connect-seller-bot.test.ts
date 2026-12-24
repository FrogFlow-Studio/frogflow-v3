import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Продавец вставляет токен сам (PULSE, 24.12.2026). Магазин, созданный через
 * /signup, сразу на v2, а подключение гоняло его через проверку переезда с v1:
 * та требовала Telegram продавца, VIP-бота и VIP-группу, и вебхук не ставился.
 */
type T = {
  id: string;
  name: string;
  modules: Record<string, boolean>;
  settings: Record<string, unknown>;
};
let tenant: T;
const calls: string[] = [];
const events: Array<Record<string, unknown>> = [];

vi.mock("@/config/env", () => ({
  env: () => ({ SECRETS_KEY: "k", TELEGRAM_API_BASE: "https://tg.test", APP_URL: "https://v3" }),
}));
vi.mock("@/core/secrets/vault", () => ({ encryptSecret: (s: string) => `enc:${s}` }));
vi.mock("@/channels/telegram/api", () => ({
  telegramApi: () => ({
    call: async () => ({ ok: true, result: { username: "Shop_bot", id: 1 } }),
  }),
}));
vi.mock("@/core/db/client.server", () => ({
  serviceDb: () => ({ from: () => ({ update: () => ({ eq: async () => ({ error: null }) }) }) }),
}));
// Новый магазин проверку переезда не проходит — как PULSE.
vi.mock("./migration.server", () => ({
  preflight: async () => ({
    ready: false,
    checks: [{ key: "vip_token", level: "block", title: "Нет токена VIP-бота", detail: "" }],
  }),
}));
vi.mock("./client-log.server", () => ({
  logEvent: async (_id: string, _kind: string, payload: Record<string, unknown>) =>
    void events.push(payload),
}));
vi.mock("@/core/tenant/resolve.server", () => ({
  requireTenant: async () => tenant,
  tenantDirectory: async () => [tenant],
  tenantContext: (t: unknown) => ({ tenant: t }),
  invalidateTenantDirectory: () => {},
  patchTenantSettings: async (_id: string, patch: Record<string, unknown>) => {
    tenant = { ...tenant, settings: { ...tenant.settings, ...patch } };
  },
}));
vi.mock("@/channels/telegram/webhook-setup.server", () => ({
  ensureTelegramWebhook: async (t: T, force: boolean) => {
    calls.push(`${t.id}:${force}`);
    return { ok: true, url: "https://v3/api/telegram/b", pending: 0 };
  },
  releaseTelegramToV1: async () => {},
}));

const { connectSellerBot } = await import("./client-settings.server");
const TOKEN = `123456:${"a".repeat(35)}`;

beforeEach(() => {
  calls.length = 0;
  events.length = 0;
  tenant = { id: "b", name: "PULSE", modules: { vip: true }, settings: { served_by: "v2" } };
});

describe("продавец подключает бота сам", () => {
  it("новый магазин на v2 без VIP-бота и чата продавца: вебхук ставится сразу", async () => {
    const r = await connectSellerBot("b", TOKEN);
    expect(r).toMatchObject({ username: "Shop_bot", webhook: { ok: true } });
    expect(calls).toEqual(["b:true"]);
    expect(events).toContainEqual(expect.objectContaining({ action: "set", ok: true }));
  });

  it("магазин ещё на v1: проверка переезда по-прежнему останавливает", async () => {
    tenant.settings = { served_by: "v1" };
    await expect(connectSellerBot("b", TOKEN)).rejects.toThrow(/нельзя перевести/);
    expect(calls).toEqual([]);
  });
});
