import { beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";

/**
 * Токен PULSE перевыпустили (25.12.2026): Telegram отвечал 401, а карточка клиента
 * показывала зелёный значок с именем бота, потому что смотрела только на сохранённый токен.
 */
let reply: Record<string, unknown>;
vi.mock("@/channels/telegram/api", () => ({ telegramApi: () => ({ call: async () => reply }) }));
vi.mock("@/core/tenant/resolve.server", () => ({
  requireTenant: async () => ({ id: "b", telegramTokenEnc: "enc", settings: { served_by: "v2" } }),
  tenantDirectory: async () => [],
  tenantContext: (t: unknown) => ({ tenant: t, secrets: { telegramToken: () => "t" } }),
  invalidateTenantDirectory: () => {},
  patchTenantSettings: async () => {},
}));

setEnvForTests({ APP_URL: "https://v3.test", TELEGRAM_API_BASE: "https://tg.test" });
const { webhookState } = await import("./client-settings.server");
const { botBadge } = await import("./client-health");

const tg = { connected: true, username: "Shop_bot" };
let expected = "";
beforeEach(async () => {
  reply = { ok: true, result: { url: "" } };
  expected = (await webhookState("b"))!.expected;
});

describe("значок бота в карточке клиента", () => {
  it("Telegram отклонил токен: красный, и сказано, что нужен новый", async () => {
    reply = { ok: false, error_code: 401, description: "Unauthorized" };
    const w = await webhookState("b");
    expect(w).toMatchObject({ ok: false, tokenDead: true, error: "Unauthorized" });
    expect(botBadge(tg, w, "v2")).toEqual({
      tone: "danger",
      text: "@Shop_bot: токен не действует, нужен новый",
    });
  });

  it("Telegram не ответил: токен мёртвым не называем", async () => {
    reply = { ok: false, error_code: 502, description: "Bad Gateway" };
    const w = await webhookState("b");
    expect(w).toMatchObject({ ok: false, tokenDead: false, error: "Bad Gateway" });
    expect(botBadge(tg, w, "v2")).toEqual({
      tone: "warn",
      text: "@Shop_bot: не удалось проверить",
    });
  });

  it("вебхук на месте — зелёный; не установлен — жёлтый", async () => {
    expect(botBadge(tg, await webhookState("b"), "v2")).toEqual({
      tone: "warn",
      text: "@Shop_bot: вебхук не установлен",
    });
    reply = { ok: true, result: { url: expected } };
    expect(botBadge(tg, await webhookState("b"), "v2")).toEqual({ tone: "ok", text: "@Shop_bot" });
  });

  it("клиент на v1: вебхук держит v1, но мёртвый токен виден; без токена — не подключён", async () => {
    reply = { ok: true, result: { url: "https://v1.test/hook" } };
    expect(botBadge(tg, await webhookState("b"), "v1")).toEqual({
      tone: "neutral",
      text: "@Shop_bot на v1",
    });
    reply = { ok: false, error_code: 401, description: "Unauthorized" };
    expect(botBadge(tg, await webhookState("b"), null)?.tone).toBe("danger");
    expect(botBadge({ connected: false, username: null }, null, "v2")).toEqual({
      tone: "neutral",
      text: "не подключён",
    });
  });
});
