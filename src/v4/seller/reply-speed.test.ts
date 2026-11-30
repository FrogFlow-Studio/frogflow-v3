import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordIncoming, recordReply } from "../agent/conversation";
import { touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { replySpeed } from "./reply-speed";

/**
 * Скорость ответа бота (062): от первого неотвеченного входящего до ответа бота;
 * два сообщения подряд — время от первого; ответ продавца сбрасывает ожидание и в
 * замер не входит; тень и тест не считаются; старше окна — не считается; чужой
 * магазин не видит.
 */
const A = "a8a8a8a8-0000-4000-8000-000000006201";
const B = "b8b8b8b8-0000-4000-8000-000000006202";
let pg: PGlite;
const NOW = new Date("2026-11-30T12:00:00Z");
const at = (minAgo: number, sec = 0) => new Date(NOW.getTime() - minAgo * 60_000 + sec * 1000);

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const db = pgliteV4(pg, { botId: A });
  const buyer = (ext: string) =>
    touchBuyer(db, { botId: A, channel: "telegram", externalId: ext, country: "KZ", name: ext });
  const inc = (buyerId: string, ext: string, now: Date, mode: "live" | "shadow" = "live") =>
    recordIncoming(db, {
      botId: A,
      buyerId,
      channel: "telegram",
      externalId: ext,
      text: "привет",
      mode,
      now,
    });
  const out = (
    buyerId: string,
    now: Date,
    source: "model" | "fallback" | "seller" = "model",
    mode: "live" | "shadow" = "live",
  ) =>
    recordReply(db, {
      botId: A,
      buyerId,
      channel: "telegram",
      text: "ответ",
      mode,
      source,
      author: source === "seller" ? "seller" : "bot",
      now,
    });
  const b1 = await buyer("rs-1");
  // 2 с.
  await inc(b1, "rs-1-a", at(60));
  await out(b1, at(60, 2));
  // Два входящих подряд: время от первого — 6 с.
  await inc(b1, "rs-1-b", at(50));
  await inc(b1, "rs-1-c", at(50, 3));
  await out(b1, at(50, 6), "fallback");
  // Продавец ответил руками, потом бот добавил ещё одно — без нового входящего, не считается.
  await inc(b1, "rs-1-d", at(40));
  await out(b1, at(40, 30), "seller");
  await out(b1, at(40, 31));
  const b2 = await buyer("rs-2");
  // 12 с — дольше 10.
  await inc(b2, "rs-2-a", at(30));
  await out(b2, at(30, 12));
  // Тень не считается.
  await inc(b2, "rs-2-s", at(20), "shadow");
  await out(b2, at(20, 1), "model", "shadow");
  // Старше 7 дней — не считается.
  await inc(b2, "rs-2-old", at(8 * 24 * 60));
  await out(b2, at(8 * 24 * 60, 1));
}, 60_000);
afterAll(async () => pg?.close());

describe("скорость ответа бота v4", () => {
  it("3 ответа: медиана 6 с, 90% — до 10,8 с, один дольше 10 с", async () => {
    const r = await replySpeed(pgliteV4(pg, { botId: A }), A, 7, NOW);
    expect(r).toEqual({
      days: 7,
      replies: 3,
      medianMs: 6000,
      p90Ms: 10800,
      over10s: 1,
      model: 2,
      fallback: 1,
    });
  });

  it("окно 30 дней берёт и старый ответ; чужой магазин не видит", async () => {
    expect((await replySpeed(pgliteV4(pg, { botId: A }), A, 30, NOW)).replies).toBe(4);
    const foreign = await replySpeed(pgliteV4(pg, { botId: B }), A, 30, NOW);
    expect(foreign).toMatchObject({ replies: 0, medianMs: null, p90Ms: null });
  });
});
