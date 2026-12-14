import { describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { clubBotsOf } from "./v4-club-bots.server";

/** Ответ getChatMember по токену и чату; чего нет — 400 «нет такого». */
function apiOf(answers: Record<string, TgResult | Error>, seen: string[]) {
  return (token: string): TelegramApi => ({
    call: async <T>(_m: string, p?: unknown) => {
      const chat = (p as { chat_id: string }).chat_id;
      seen.push(`${token}@${chat}`);
      const a = answers[`${token}@${chat}`] ?? { ok: false, error_code: 400, description: "no" };
      if (a instanceof Error) throw a;
      return a as TgResult<T>;
    },
    fileUrl: (f) => f,
  });
}

const admin: TgResult = {
  ok: true,
  result: { status: "administrator", can_invite_users: true, can_restrict_members: true },
};

function ctx(
  vip: boolean,
  mainToken: string | null = "11:main",
): Pick<TenantContext, "tenant" | "secrets"> {
  return {
    tenant: {
      modules: { vip },
      settings: {
        telegram: { username: "shop_main_bot" },
        vip: vip ? { token_enc: "enc", username: "shop_vip_bot" } : undefined,
      },
    } as unknown as TenantContext["tenant"],
    secrets: {
      telegramToken: () => {
        if (!mainToken) throw new Error("нет токена");
        return mainToken;
      },
      vipToken: () => "22:vip",
    },
  };
}

describe("боты чатов клуба для панели", () => {
  it("чат клуба и чаты потоков без повторов; каждый бот — свой ответ", async () => {
    const seen: string[] = [];
    const r = await clubBotsOf(
      ctx(true),
      ["-1001", null, "-1001", "-1002", " "],
      apiOf(
        {
          "11:main@-1001": admin,
          "22:vip@-1001": admin,
          "22:vip@-1002": { ok: false, error_code: 502, description: "Bad Gateway" },
        },
        seen,
      ),
    );
    expect(r.main).toBe("@shop_main_bot");
    expect(r.vip).toEqual({ bot: "@shop_vip_bot" });
    expect(r.chats).toEqual([
      { chatId: "-1001", main: "admin", vip: "admin" },
      { chatId: "-1002", main: "not_admin", vip: "unknown" },
    ]);
    expect(seen.sort()).toEqual(["11:main@-1001", "11:main@-1002", "22:vip@-1001", "22:vip@-1002"]);
  });

  it("без модуля VIP VIP-бота не спрашивает; нет токена основного — «не админ»", async () => {
    const seen: string[] = [];
    const r = await clubBotsOf(ctx(false, null), ["-1001"], apiOf({}, seen));
    expect(r.vip).toBeNull();
    expect(r.chats).toEqual([{ chatId: "-1001", main: "not_admin", vip: "none" }]);
    expect(seen).toEqual([]);
  });

  it("чатов нет — Telegram не спрашивает", async () => {
    const seen: string[] = [];
    const r = await clubBotsOf(ctx(true), [null], apiOf({}, seen));
    expect(r.chats).toEqual([]);
    expect(seen).toEqual([]);
  });
});
