import { describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import { clubBotAdmin } from "./club-admins";

const api = (answer: TgResult | Error, seen: unknown[] = []): TelegramApi => ({
  call: async <T>(_m: string, p?: unknown) => {
    seen.push(p);
    if (answer instanceof Error) throw answer;
    return answer as TgResult<T>;
  },
  fileUrl: (f) => f,
});

describe("админ ли бот группы клуба", () => {
  it("спрашивает про самого бота: id из токена", async () => {
    const seen: unknown[] = [];
    const r = await clubBotAdmin(
      api({ ok: true, result: { status: "creator" } }, seen),
      "123456:AAA",
      "-1001",
    );
    expect(r).toBe("admin");
    expect(seen).toEqual([{ chat_id: "-1001", user_id: 123456 }]);
  });

  it("админ без права банить или приглашать — не админ", async () => {
    const admin = (extra: object) =>
      clubBotAdmin(api({ ok: true, result: { status: "administrator", ...extra } }), "1:x", "-1");
    expect(await admin({ can_invite_users: true, can_restrict_members: true })).toBe("admin");
    expect(await admin({ can_invite_users: true })).toBe("not_admin");
    expect(await admin({ can_restrict_members: true })).toBe("not_admin");
    expect(await clubBotAdmin(api({ ok: true, result: { status: "member" } }), "1:x", "-1")).toBe(
      "not_admin",
    );
  });

  it("точный отказ — не админ; 5xx, обрыв, плохой токен — не удалось спросить", async () => {
    expect(
      await clubBotAdmin(
        api({ ok: false, error_code: 400, description: "chat not found" }),
        "1:x",
        "-1",
      ),
    ).toBe("not_admin");
    expect(await clubBotAdmin(api({ ok: false, error_code: 502 }), "1:x", "-1")).toBe("unknown");
    expect(await clubBotAdmin(api(new Error("timeout")), "1:x", "-1")).toBe("unknown");
    expect(await clubBotAdmin(api({ ok: true, result: {} }), "abc", "-1")).toBe("unknown");
  });
});
