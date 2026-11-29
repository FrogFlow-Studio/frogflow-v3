import { describe, expect, it } from "vitest";
import type { TelegramApi } from "@/channels/telegram/api";
import { refreshVipCount } from "./vip";
import type { V4Db } from "../core/db";

function api(result: { ok: boolean; result?: number }): TelegramApi {
  return { call: async () => result } as unknown as TelegramApi;
}

describe("счётчик VIP-группы", () => {
  it("пишет число из Telegram и не затирает его нулём при сбое", async () => {
    const calls: unknown[] = [];
    const db: V4Db = {
      async call(fn, args) {
        calls.push({ fn, args });
        return [{ note_vip_count: 12 }];
      },
    };
    expect(
      await refreshVipCount(db, api({ ok: true, result: 12 }), { botId: "b", chatId: "-100" }),
    ).toBe(12);
    expect(calls).toHaveLength(1);
    expect(
      await refreshVipCount(db, api({ ok: false }), { botId: "b", chatId: "-100" }),
    ).toBeNull();
    expect(calls).toHaveLength(1);
  });
});

describe("VIP-группа в v4 целиком: крон считает, «Сегодня» показывает (#230)", () => {
  it("крон vip-count пишет людей группы, сводка видит их и действующие подписки", async () => {
    const { v4Db, pgliteV4 } = await import("@/v4/test/pg");
    const { runV4Cron } = await import("../jobs/cron.server");
    const { vipSummary, saveProduct } = await import("../core/platform");
    const pg = await v4Db();
    const BOT = "d0d0d0d0-0000-4000-8000-000000000043";
    try {
      await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [BOT]);
      const club = await saveProduct(pgliteV4(pg), {
        botId: BOT,
        title: "VIP клуб",
        kind: "club",
        priceMinor: 500_000,
        description: "",
      });
      if (!club.ok) throw new Error("товар");
      await pg.query("update v4.products set club_chat_id = '-100777' where id = $1", [club.value]);
      const buyers = await pg.query<{ id: string }>(
        `insert into v4.buyers (bot_id, language) values ($1, 'ru'), ($1, 'ru') returning id`,
        [BOT],
      );
      for (const [i, b] of buyers.rows.entries())
        await pg.query(
          `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
           values ($1, $2, $3, 'club', 'active', 'manual', now() - interval '40 days',
                   now() + ($4 || ' days')::interval, 'seller:test')`,
          [BOT, b.id, club.value, i === 0 ? "10" : "-1"],
        );
      const db = pgliteV4(pg, { botId: BOT });
      expect(await vipSummary(db, BOT)).toEqual({
        chatId: "-100777",
        members: null,
        countedAt: null,
        active: 1,
      });
      const asked: string[] = [];
      const telegram = {
        call: async (method: string, p?: { chat_id?: string }) => {
          asked.push(`${method}:${p?.chat_id}`);
          return { ok: true, result: 37 };
        },
      } as unknown as TelegramApi;
      const out = await runV4Cron("vip-count", {
        db: pgliteV4(pg),
        botIds: [BOT],
        shops: async () => [
          {
            botId: BOT,
            telegram,
            zernio: { instagram: null, whatsapp: null },
            sellerChatIds: [],
            sellerLang: "ru",
          },
        ],
        appUrl: "https://frogflow.tech",
        operator: null,
      });
      expect(out).toMatchObject({ counted: 1, missed: 0 });
      expect(asked).toEqual(["getChatMemberCount:-100777"]);
      expect(await vipSummary(db, BOT)).toMatchObject({
        chatId: "-100777",
        members: 37,
        active: 1,
      });
    } finally {
      await pg.close();
    }
  }, 60_000);
});
