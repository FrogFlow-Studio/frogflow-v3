import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import {
  claimManagedBot,
  handleManagedBot,
  managedBotLink,
  suggestedBotUsername,
} from "./managed-bots";

/**
 * Бот без BotFather (140, этап 10.9): заявка магазина v4 → апдейт managed_bot
 * бот-создателю → токен → подключение. Заявку берёт условная запись: второй
 * такой же апдейт её не найдёт; чужой создатель — тоже; сбой подключения
 * заявку возвращает (Telegram повторит апдейт).
 */
const A = "a1a1a1a1-0000-4000-8000-000000000140";
const B = "b1b1b1b1-0000-4000-8000-000000000140";
let pg: PGlite;
const svc = () => pgliteV4(pg);
const update = (username: string, creator = 555, bot = 9001) => ({
  update_id: 1,
  managed_bot: { user: { id: creator, language_code: "ru" }, bot: { id: bot, username } },
});

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
}, 60_000);
afterAll(async () => pg?.close());

describe("бот без BotFather", () => {
  it("имя бота по правилам Telegram и ссылка t.me/newbot", () => {
    expect(suggestedBotUsername("Lash Academy!", A)).toBe("lash_academy_bot");
    expect(suggestedBotUsername("мой магазин", A)).toBe("shop_a1a1a1_bot");
    expect(suggestedBotUsername("cakebot", A)).toBe("cakebot");
    expect(suggestedBotUsername("x".repeat(40), A)).toMatch(/^[a-z][a-z0-9_]{3,30}bot$/);
    expect(managedBotLink("frogflow_maker_bot", "lash_academy_bot", "Lash Academy")).toBe(
      "https://t.me/newbot/frogflow_maker_bot/lash_academy_bot?name=Lash%20Academy",
    );
  });

  it("заявка → апдейт → токен и подключение; повтор апдейта заявку не найдёт", async () => {
    expect(
      await claimManagedBot(pgliteV4(pg, { botId: A }), {
        botId: A,
        username: "lash_academy_bot",
        ownerTg: 555,
      }),
    ).toEqual({ ok: true, value: true });
    const connected: [string, string][] = [];
    const deps = {
      db: svc(),
      token: async (tg: number) => `${tg}:TOKEN`,
      connect: async (botId: string, token: string) => {
        connected.push([botId, token]);
      },
    };
    // Чужой создатель (не владелец магазина) — заявку не берёт.
    expect(await handleManagedBot({ ...deps, update: update("Lash_Academy_bot", 777) })).toEqual({
      kind: "no_claim",
    });
    expect(await handleManagedBot({ ...deps, update: update("Lash_Academy_bot") })).toEqual({
      kind: "connected",
      botId: A,
      username: "Lash_Academy_bot",
    });
    expect(connected).toEqual([[A, "9001:TOKEN"]]);
    expect(await handleManagedBot({ ...deps, update: update("Lash_Academy_bot") })).toEqual({
      kind: "no_claim",
    });
    expect(connected).toHaveLength(1);
    expect(await handleManagedBot({ ...deps, update: { update_id: 2, message: {} } })).toEqual({
      kind: "ignored",
    });
  });

  it("сбой подключения возвращает заявку — повтор апдейта подключает", async () => {
    await claimManagedBot(pgliteV4(pg, { botId: B }), {
      botId: B,
      username: "cake_shop_bot",
      ownerTg: null,
    });
    let fail = true;
    const deps = {
      db: svc(),
      update: update("cake_shop_bot", 1, 42),
      token: async () => "42:T",
      connect: async () => {
        if (fail) throw new Error("webhook down");
      },
    };
    await expect(handleManagedBot(deps)).rejects.toThrow("webhook down");
    fail = false;
    expect(await handleManagedBot(deps)).toMatchObject({ kind: "connected", botId: B });
  });

  it("чужая открытая заявка на то же имя — отказ; чужой магазин заявку не ставит", async () => {
    await claimManagedBot(pgliteV4(pg, { botId: A }), {
      botId: A,
      username: "same_name_bot",
      ownerTg: null,
    });
    expect(
      await claimManagedBot(pgliteV4(pg, { botId: B }), {
        botId: B,
        username: "same_name_bot",
        ownerTg: null,
      }),
    ).toEqual({ ok: false, code: "bad_status" });
    expect(
      await claimManagedBot(pgliteV4(pg, { botId: B }), {
        botId: A,
        username: "other_bot",
        ownerTg: null,
      }),
    ).toEqual({ ok: false, code: "foreign_bot" });
  });

  it("просроченная заявка (больше часа) не берётся", async () => {
    await claimManagedBot(pgliteV4(pg, { botId: A }), {
      botId: A,
      username: "late_bot",
      ownerTg: null,
    });
    await pg.query(
      "update v4.managed_bot_claims set expires_at = now() - interval '1 minute' where bot_id = $1",
      [A],
    );
    expect(
      await handleManagedBot({
        db: svc(),
        update: update("late_bot"),
        token: async () => "t",
        connect: async () => undefined,
      }),
    ).toEqual({ kind: "no_claim" });
  });
});
