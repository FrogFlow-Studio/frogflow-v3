import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import { createOffer, pressBuy } from "../seller/offers";
import { pgliteV4, v4Db } from "../test/pg";
import { runV4Cron, type V4CronDeps, type V4Shop } from "./cron.server";

/**
 * Брошенная корзина (048, опись 03.12; модуль cart_reminder). Предложение без
 * «Купить» дольше порога — покупателю одно напоминание на его языке: что выбрал и
 * сумма. Второй проход и два крона сразу второго не шлют; купил — не напоминаем;
 * Direct с закрытым окном 24 ч — не отмечаем и не шлём; модуль выключен — тишина.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000048a";
const H = 3_600_000;
let pg: PGlite;
let product = "";
let product2 = "";
const T0 = Date.parse("2026-12-10T08:00:00Z");

type Tg = { chat: string; text: string };
function deps(at: number, tg: Tg[], dm: unknown[][], hours: number | null = 6): V4CronDeps {
  const telegram: TelegramApi = {
    call: async <T>(_m: string, p?: unknown) => {
      const x = p as { chat_id: string; text: string };
      tg.push({ chat: String(x.chat_id), text: x.text });
      return { ok: true } as TgResult<T>;
    },
    fileUrl: (f) => f,
  };
  const shop: V4Shop = {
    botId: A,
    telegram,
    zernio: { instagram: "acc-shop", whatsapp: null },
    sellerChatIds: ["5001"],
    sellerLang: "ru",
  };
  return {
    db: pgliteV4(pg),
    botIds: [A],
    shops: async () => [shop],
    cartReminderHours: async () => new Map(hours == null ? [] : [[A, hours]]),
    appUrl: "https://frogflow.tech/",
    operator: null,
    sendInbox: async (...args): Promise<SendResult> => {
      dm.push(args);
      return { ok: true };
    },
    now: () => at,
  };
}

async function buyer(channel: string, ext: string, lang: string, inboundAt: number | null) {
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', $2) returning id",
      [A, lang],
    )
  ).rows[0]!.id;
  await pg.query(
    `insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id, conversation_id, last_inbound_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      A,
      channel,
      ext,
      b,
      channel === "telegram" ? null : `conv-${ext}`,
      inboundAt ? new Date(inboundAt).toISOString() : null,
    ],
  );
  return b;
}

async function offer(buyerId: string, ids: string[], at: number) {
  const r = await createOffer(pgliteV4(pg, { botId: A }), {
    botId: A,
    buyerId,
    productIds: ids,
    mode: "live",
    now: new Date(at),
  });
  if (!r.ok) throw new Error(r.reason);
  return r.offer.offerId;
}

const nudges = async () =>
  (
    await pg.query<{ n: number }>(
      "select count(*)::int as n from v4.notifications where bot_id = $1 and kind = 'cart_nudge'",
      [A],
    )
  ).rows[0]!.n;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const ins = async (title: string, price: number) =>
    (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, $2, 'file', $3) returning id",
        [A, title, price],
      )
    ).rows[0]!.id;
  product = await ins("Гайд по уходу", 300_000);
  product2 = await ins("Чек-лист", 100_000);
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("напоминание о брошенной корзине", () => {
  it("раньше порога — тихо; после — одно напоминание на языке покупателя; второй проход — ничего", async () => {
    const b = await buyer("telegram", "7001", "kk", null);
    await offer(b, [product, product2], T0);
    const tg: Tg[] = [];
    const dm: unknown[][] = [];
    await runV4Cron("tick", deps(T0 + 5 * H, tg, dm));
    expect(await nudges()).toBe(0);

    const r = await runV4Cron("tick", deps(T0 + 7 * H, tg, dm));
    expect(r.cartNudged).toBe(1);
    await runV4Cron("notify-now", deps(T0 + 7 * H, tg, dm));
    const sent = tg.filter((m) => m.chat === "7001");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Сіз таңдадыңыз: Гайд по уходу, Чек-лист — сомасы 4000.00 KZT");

    // Повтор и два крона сразу: отметка уже стоит — второго нет.
    const [x, y] = await Promise.all([
      runV4Cron("tick", deps(T0 + 8 * H, tg, dm)),
      runV4Cron("tick", deps(T0 + 8 * H, tg, dm)),
    ]);
    expect(Number(x.cartNudged) + Number(y.cartNudged)).toBe(0);
    expect(await nudges()).toBe(1);
  });

  it("покупатель нажал «Купить» — не напоминаем", async () => {
    const b = await buyer("telegram", "7002", "ru", null);
    const id = await offer(b, [product], T0);
    const pressed = await pressBuy(pgliteV4(pg, { botId: A }), {
      botId: A,
      buyerId: b,
      offerId: id,
      now: new Date(T0 + H),
    });
    expect(pressed.kind).not.toBe("refused");
    const before = await nudges();
    await runV4Cron("tick", deps(T0 + 9 * H, [], []));
    expect(await nudges()).toBe(before);
  });

  it("Direct с закрытым окном 24 ч — не отмечаем; покупатель написал — напоминаем", async () => {
    const b = await buyer("instagram", "ig-7003", "ru", T0 - 30 * H);
    const id = await offer(b, [product], T0);
    const before = await nudges();
    await runV4Cron("tick", deps(T0 + 7 * H, [], []));
    expect(await nudges()).toBe(before);
    const mark = await pg.query<{ nudged_at: string | null }>(
      "select nudged_at from v4.offers where id = $1",
      [id],
    );
    expect(mark.rows[0]?.nudged_at).toBeNull();
    await pg.query("update v4.buyer_channels set last_inbound_at = $2 where external_id = $1", [
      "ig-7003",
      new Date(T0 + 7 * H).toISOString(),
    ]);
    await runV4Cron("tick", deps(T0 + 8 * H, [], []));
    expect(await nudges()).toBe(before + 1);
  });

  it("модуль выключен (нет порога) — никому не пишем", async () => {
    const b = await buyer("telegram", "7004", "ru", null);
    await offer(b, [product], T0);
    const before = await nudges();
    const r = await runV4Cron("tick", deps(T0 + 10 * H, [], [], null));
    expect(r.cartNudged).toBe(0);
    expect(await nudges()).toBe(before);
  });

  it("карточка воронки или рассылки — не «Вы выбрали»: не напоминаем (054)", async () => {
    const b = await buyer("telegram", "7005", "ru", null);
    const r = await createOffer(pgliteV4(pg, { botId: A }), {
      botId: A,
      buyerId: b,
      productIds: [product],
      mode: "live",
      now: new Date(T0),
      origin: "funnel",
    });
    if (!r.ok) throw new Error(r.reason);
    const tg: Tg[] = [];
    await runV4Cron("tick", deps(T0 + 11 * H, tg, []));
    await runV4Cron("notify-now", deps(T0 + 11 * H, tg, []));
    const mark = await pg.query<{ nudged_at: string | null; origin: string }>(
      "select nudged_at, origin from v4.offers where id = $1",
      [r.offer.offerId],
    );
    expect(mark.rows[0]).toEqual({ nudged_at: null, origin: "funnel" });
    expect(tg.filter((m) => m.chat === "7005")).toEqual([]);
  });

  it("50 предложений Direct с закрытым окном не вытесняют Telegram (054)", async () => {
    for (let i = 0; i < 50; i++) {
      const b = await buyer("instagram", `ig-crowd-${i}`, "ru", T0 - 40 * H);
      await offer(b, [product], T0 - H);
    }
    const t = await buyer("telegram", "7006", "ru", null);
    const id = await offer(t, [product], T0);
    const tg: Tg[] = [];
    await runV4Cron("tick", deps(T0 + 12 * H, tg, []));
    await runV4Cron("notify-now", deps(T0 + 12 * H, tg, []));
    const mark = await pg.query<{ nudged_at: string | null }>(
      "select nudged_at from v4.offers where id = $1",
      [id],
    );
    expect(mark.rows[0]?.nudged_at).not.toBeNull();
    expect(tg.filter((m) => m.chat === "7006")).toHaveLength(1);
  }, 60_000);
});
