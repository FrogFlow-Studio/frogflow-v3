import { laneOf } from "@/core/tenant/directory";
import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { V4Db } from "../core/db";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { postCard, runShopHook, telegramShopEvent, zernioShopEvent } from "./shop-hook";
import type { Delivery } from "./card";

/**
 * Ход из вебхука. Откуда: план 7 декабря. Магазин v2 сюда не входит.
 * Повтор события и проигравшая версия памяти вторую карточку не шлют.
 */

const A = "a7a7a7a7-0000-4000-8000-000000000071";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: [],
  minDate: "2026-12-07",
};

let pg: PGlite;
let productId = "";
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  productId = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Палитра', 'file', 5000) returning id",
      [A],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

function poster() {
  const calls: { text: string; buttons: string[]; edit?: string }[] = [];
  const send = async (message: {
    text: string;
    buttons: { label: string }[];
    editMessageId?: string;
  }) => {
    calls.push({
      text: message.text,
      buttons: message.buttons.map((b) => b.label),
      ...(message.editMessageId ? { edit: message.editMessageId } : {}),
    });
    return { outcome: "sent" as const, messageId: "m1" };
  };
  return { calls, send };
}

describe("вебхук карточки", () => {
  it("магазин v2 остаётся на прежнем пути, v4 зовёт ход", () => {
    expect(laneOf("v2") === "v4").toBe(false);
    expect(laneOf("v4") === "v4").toBe(true);
    expect(laneOf(undefined) === "v4").toBe(false);
    const telegram = readFileSync("src/routes/api/telegram.$botId.ts", "utf8");
    expect(telegram.indexOf("laneOf")).toBeLessThan(telegram.indexOf("handleTelegramUpdate"));
    const zernio = readFileSync("src/channels/zernio/intake.server.ts", "utf8");
    expect(zernio.indexOf('laneOf(found.tenant.settings.served_by) === "v4"')).toBeLessThan(
      zernio.indexOf('found.tenant.settings.served_by !== "v2"'),
    );
    expect(zernioShopEvent({ event: "comment.received", id: "c1" })).toBeNull();
    expect(
      zernioShopEvent({
        id: "z1",
        event: "message.received",
        message: { platform: "instagram", text: "хочу", sender: { id: "ig" } },
      })?.channel,
    ).toBe("instagram");
    expect(
      zernioShopEvent({
        id: "z2",
        event: "message.received",
        message: {
          platform: "whatsapp",
          sender: { id: "wa" },
          metadata: { buttonPayload: "open:1" },
        },
      })?.tap,
    ).toEqual({ kind: "button", data: "open:1" });
  });

  it("старт пишет память и одну карточку, повтор того же события молчит", async () => {
    await db().call("touch_buyer", {
      p_bot_id: A,
      p_channel: "telegram",
      p_external_id: "7",
      p_language: "kk",
      p_country: "KZ",
    });
    const out = poster();
    const first = await runShopHook(db(), {
      botId: A,
      shop,
      event: { eventId: "1", channel: "telegram", chatId: "7", tap: { kind: "start" } },
      send: out.send,
    });
    expect(first.duplicate).toBe(false);
    expect(first.sent).toBe(true);
    expect(out.calls).toHaveLength(1);
    expect(out.calls[0]!.text).toContain("Палитра");
    expect(out.calls[0]!.text).not.toMatch(/напишите/);
    const again = await runShopHook(db(), {
      botId: A,
      shop,
      event: { eventId: "1", channel: "telegram", chatId: "7", tap: { kind: "start" } },
      send: out.send,
    });
    expect(again.duplicate).toBe(true);
    expect(again.memory.messageId).toBe("m1");
    expect(out.calls).toHaveLength(1);
    const memory = await pg.query<{ shop_memory: { messageId: string }; shop_rev: number }>(
      "select shop_memory, shop_rev from v4.buyer_channels where external_id = '7'",
    );
    expect(memory.rows[0]!.shop_memory.messageId).toBe("m1");
    expect(memory.rows[0]!.shop_rev).toBeGreaterThan(0);
    const orders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    expect(orders.rows[0]!.n).toBe(0);
    const opened = await runShopHook(db(), {
      botId: A,
      shop,
      event: {
        eventId: "2",
        channel: "telegram",
        chatId: "7",
        tap: { kind: "button", data: `open:${productId}` },
      },
      send: out.send,
    });
    expect(opened.sent).toBe(true);
    expect(out.calls.at(-1)!.buttons).toContain("Купить");
  });

  it("отправка упала исключением после записи памяти: повтор события не шлёт второй раз (Дыры 14)", async () => {
    await db().call("touch_buyer", {
      p_bot_id: A,
      p_channel: "telegram",
      p_external_id: "714",
      p_language: "ru",
      p_country: "KZ",
    });
    let calls = 0;
    const throwing = async () => {
      calls++;
      throw new Error("socket hang up");
    };
    const event = {
      eventId: "d14-1",
      channel: "telegram" as const,
      chatId: "714",
      tap: { kind: "start" as const },
    };
    // Обрыв мог дойти до покупателя: не повторять и не откатывать шаг — как «unknown».
    const first = await runShopHook(db(), { botId: A, shop, event, send: throwing });
    expect(first).toMatchObject({ sent: true, duplicate: false, lost: false });
    const again = await runShopHook(db(), { botId: A, shop, event, send: throwing });
    expect(again.duplicate).toBe(true);
    expect(calls).toBe(1);
  });

  it("ход упал до записи памяти: событие отпущено, повтор проходит заново", async () => {
    const event = {
      eventId: "d14-2",
      channel: "telegram" as const,
      chatId: "714",
      tap: { kind: "start" as const },
    };
    const broken = {
      ...db(),
      call: async (fn: string, args: Record<string, unknown>) => {
        if (fn === "save_shop_memory") throw new Error("connection reset");
        return db().call(fn as never, args as never);
      },
    } as unknown as V4Db;
    await expect(
      runShopHook(broken, { botId: A, shop, event, send: poster().send }),
    ).rejects.toThrow("connection reset");
    const out = poster();
    const retry = await runShopHook(db(), { botId: A, shop, event, send: out.send });
    expect(retry.duplicate).toBe(false);
    expect(out.calls).toHaveLength(1);
  });

  it("голос и реакция заказ не создают", async () => {
    const before = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    const out = poster();
    await runShopHook(db(), {
      botId: A,
      shop,
      event: telegramShopEvent({ update_id: 3, message: { chat: { id: 7 }, voice: {} } })!,
      send: out.send,
    });
    await runShopHook(db(), {
      botId: A,
      shop,
      event: telegramShopEvent({
        update_id: 4,
        message_reaction: { chat: { id: 7 } },
      })!,
      send: out.send,
    });
    const after = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
    expect(out.calls.some((c) => c.text.includes("Голос"))).toBe(true);
    expect(out.calls.filter((c) => c.text.includes("Голос"))).toHaveLength(1);
  });

  it("две записи одной версии: вторая проигрывает, ход повторяется от свежей памяти и шлёт одну карточку (8.11)", async () => {
    await db().call("touch_buyer", {
      p_bot_id: A,
      p_channel: "telegram",
      p_external_id: "8",
      p_country: "KZ",
    });
    const memory = {
      messageId: null,
      page: 0,
      draft: {},
      offerId: null,
      orderId: null,
      buyerId: null,
      handoff: false,
    };
    const won = await db().call("save_shop_memory", {
      p_bot_id: A,
      p_channel: "telegram",
      p_external_id: "8",
      p_memory: memory,
      p_rev: 0,
    });
    const lost = await db().call("save_shop_memory", {
      p_bot_id: A,
      p_channel: "telegram",
      p_external_id: "8",
      p_memory: { ...memory, page: 1 },
      p_rev: 0,
    });
    expect(won[0]?.state).toBe("saved");
    expect(lost[0]?.state).toBe("lost");
    const kept = await pg.query<{ page: number }>(
      "select (shop_memory->>'page')::int page from v4.buyer_channels where external_id = '8'",
    );
    expect(kept.rows[0]!.page).toBe(0);

    let saves = 0;
    const racing: V4Db = {
      async call(fn, args) {
        if (fn === "save_shop_memory" && saves === 0) {
          saves += 1;
          await db().call(fn, args);
          return db().call(fn, args);
        }
        return db().call(fn, args);
      },
    };
    const out = poster();
    const turn = await runShopHook(racing, {
      botId: A,
      shop,
      event: { eventId: "race", channel: "telegram", chatId: "8", tap: { kind: "start" } },
      send: out.send,
    });
    // Раньше проигравший ход молчал. Теперь он перечитывает память и отвечает один раз.
    expect(turn.lost).toBe(false);
    expect(out.calls).toHaveLength(1);
  });

  it("некуда отправить: покупатель молчит, продавец видит текст карточки, шаг памяти старый", async () => {
    const out = poster();
    await runShopHook(db(), {
      botId: A,
      shop,
      send: out.send,
      event: { eventId: "addr-1", channel: "telegram", chatId: "addr", tap: { kind: "start" } },
    });
    expect(out.calls).toHaveLength(1);
    expect(out.calls[0]!.text).toContain("Палитра");
    out.calls.length = 0;
    const silent = await runShopHook(db(), {
      botId: A,
      shop,
      event: {
        eventId: "addr-2",
        channel: "telegram",
        chatId: "addr",
        tap: { kind: "button", data: `open:${productId}` },
      },
    });
    expect(silent.sent).toBe(false);
    expect(out.calls).toEqual([]);
    const seller = await pg.query<{ text: string }>(
      `select detail->>'text' text from v4.cases
        where bot_id = $1 and kind = 'seller_request' and detail->>'reason' = 'no_address'`,
      [A],
    );
    expect(seller.rows[0]!.text).toContain("Палитра");
    expect(seller.rows[0]!.text).toContain("50.00");
    const memory = await pg.query<{ offer: string | null; page: number }>(
      `select shop_memory->>'offerId' offer, coalesce((shop_memory->>'page')::int, 0) page
         from v4.buyer_channels where bot_id = $1 and external_id = 'addr'`,
      [A],
    );
    expect(memory.rows[0]!.page).toBe(0);
    const again = await runShopHook(db(), {
      botId: A,
      shop,
      send: out.send,
      event: { eventId: "addr-3", channel: "telegram", chatId: "addr", tap: { kind: "start" } },
    });
    expect(again.sent).toBe(true);
    expect(out.calls[0]!.text).toContain("Палитра");
  });

  it("правку отвергли — одно новое сообщение, обрыв вторым не закрываем", async () => {
    const failed: Delivery = {
      op: "edit",
      messageId: "m1",
      card: { screen: "catalog", text: "1/1", buttons: [] },
    };
    const calls: string[] = [];
    const posted = await postCard(failed, "7", async (message) => {
      calls.push(message.editMessageId ? "edit" : "send");
      return {
        outcome: message.editMessageId ? "failed" : "sent",
        messageId: message.editMessageId ? null : "m2",
      };
    });
    expect(calls).toEqual(["edit", "send"]);
    expect(posted.messageId).toBe("m2");
    const lostCalls: string[] = [];
    await postCard(failed, "7", async (message) => {
      lostCalls.push(message.editMessageId ? "edit" : "send");
      return { outcome: "unknown", messageId: null };
    });
    expect(lostCalls).toEqual(["edit"]);
  });
});
