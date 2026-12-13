import type { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import { setEnvForTests } from "@/config/env";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { claimManagedBot } from "@/v4/channels/managed-bots";

/**
 * Бот-создатель платформы (10.9): без Bot Management Mode не сохраняется; апдейт
 * managed_bot просит токен getManagedBotToken(user_id = бот) и пишет создателю
 * на его языке, подключился ли бот.
 */
const calls: { method: string; payload: Record<string, unknown> }[] = [];
let me: Record<string, unknown> = {};
vi.mock("@/channels/telegram/api", async (orig) => ({
  ...(await orig<object>()),
  telegramApi: () => ({
    call: async (method: string, payload: Record<string, unknown> = {}) => {
      calls.push({ method, payload });
      return method === "getMe" ? { ok: true, result: me } : { ok: true, result: true };
    },
    fileUrl: (f: string) => f,
  }),
}));

const { processManagerUpdate, saveManagerBot } = await import("./managed-bot.server");

const A = "a1a1a1a1-0000-4000-8000-0000000a0140";
let pg: PGlite;

beforeAll(async () => {
  setEnvForTests({});
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => {
  setEnvForTests(undefined);
  await pg?.close();
});
afterEach(() => {
  calls.length = 0;
});

describe("бот-создатель", () => {
  it("без Bot Management Mode не сохраняется, вебхук не ставится", async () => {
    me = { username: "maker_bot", can_manage_bots: false };
    await expect(saveManagerBot("123456789:" + "A".repeat(35))).rejects.toThrow(
      "Bot Management Mode",
    );
    expect(calls.map((c) => c.method)).toEqual(["getMe"]);
  });

  it("апдейт: токен по id бота, подключение, сообщение создателю на его языке", async () => {
    await claimManagedBot(pgliteV4(pg, { botId: A }), {
      botId: A,
      username: "kz_shop_bot",
      ownerTg: 555,
    });
    const sent: { method: string; payload: Record<string, unknown> }[] = [];
    const api: TelegramApi = {
      call: async <T>(method: string, payload?: unknown) => {
        sent.push({ method, payload: payload as Record<string, unknown> });
        return (
          method === "getManagedBotToken" ? { ok: true, result: "9001:SECRET" } : { ok: true }
        ) as TgResult<T>;
      },
      fileUrl: (f) => f,
    };
    const connected: string[] = [];
    const r = await processManagerUpdate(
      {
        update_id: 7,
        managed_bot: {
          user: { id: 555, language_code: "kk" },
          bot: { id: 9001, username: "kz_shop_bot" },
        },
      },
      {
        manager: { username: "maker_bot", api },
        db: pgliteV4(pg),
        connect: async (botId, token) => {
          connected.push(`${botId}|${token}`);
        },
      },
    );
    expect(r).toMatchObject({ kind: "connected", botId: A });
    expect(sent[0]).toEqual({ method: "getManagedBotToken", payload: { user_id: 9001 } });
    expect(connected).toEqual([`${A}|9001:SECRET`]);
    expect(sent[1]!.method).toBe("sendMessage");
    expect(sent[1]!.payload.chat_id).toBe(555);
    expect(String(sent[1]!.payload.text)).toContain("@kz_shop_bot боты дүкенге қосылды");
    // Токен в сообщение не попадает.
    expect(JSON.stringify(sent.slice(1))).not.toContain("SECRET");
  });
});
