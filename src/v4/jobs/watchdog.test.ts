import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { saveProduct, touchBuyer } from "../core/platform";
import { probeCatalog, watchShop } from "./watchdog";

/**
 * Сторож магазинов v4 (133, этап 10.1): раз в час на магазин; плохо (проба
 * упала, трое без ответа, пять застрявших уведомлений) — одно дело bot_silent
 * оператору в час; сводка для страницы статуса — только числа.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a133";
const B = "bbbbbbbb-0000-4000-8000-00000000b133";
const C = "cccccccc-0000-4000-8000-00000000c133";
const NOW = new Date("2026-12-13T10:20:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
let pg: PGlite;
let n = 0;

async function say(bot: string, buyer: string, author: "buyer" | "seller" | "bot", at: string) {
  await pg.query(
    `insert into v4.messages (bot_id, buyer_id, channel, direction, author, text, created_at)
     values ($1, $2, 'telegram', $3, $4, 'привет', $5)`,
    [bot, buyer, author === "buyer" ? "in" : "out", author, at],
  );
}
const buyerOf = (bot: string) =>
  touchBuyer(pgliteV4(pg, { botId: bot }), {
    botId: bot,
    channel: "telegram",
    externalId: `w${++n}`,
    country: "KZ",
  });
const svc = () => pgliteV4(pg);
const silentCases = async (bot: string) =>
  (
    await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'bot_silent'",
      [bot],
    )
  ).rows[0]!.n;

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B, C])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("сигналы книги", () => {
  it("без ответа: последнее слово покупателя 10 мин – 2 ч, без передачи и без продавца", async () => {
    const old = await buyerOf(A);
    await say(A, old, "buyer", ago(20)); // ждёт — считается
    const answered = await buyerOf(A);
    await say(A, answered, "buyer", ago(30));
    await say(A, answered, "bot", ago(29)); // бот ответил — нет
    const fresh = await buyerOf(A);
    await say(A, fresh, "buyer", ago(5)); // ещё рано — нет
    const ancient = await buyerOf(A);
    await say(A, ancient, "buyer", ago(180)); // старше 2 ч — нет
    const seller = await buyerOf(A);
    await say(A, seller, "seller", ago(60));
    await say(A, seller, "buyer", ago(40)); // продавец в разговоре — нет
    const r = await pg.query<{ s: { unanswered: number; stuck: number } }>(
      "select v4.watch_signals($1, $2) s",
      [A, NOW.toISOString()],
    );
    expect(r.rows[0]!.s).toEqual({ unanswered: 1, stuck: 0 });
  });

  it("застрявшие: «в отправке» > 15 мин, срочные в очереди > 30 мин", async () => {
    const rows: Array<[string, string, string]> = [
      ["sending", "now", ago(20)],
      ["queued", "now", ago(40)],
      ["queued", "digest", ago(40)], // сводка ждёт своего часа — нет
      ["sending", "now", ago(5)], // ещё отправляется — нет
      ["sent", "now", ago(50)],
    ];
    for (const [i, [status, urgency, at]] of rows.entries())
      await pg.query(
        `insert into v4.notifications (bot_id, audience, urgency, kind, dedupe_key, status, created_at, sent_at)
         values ($1, 'seller', $2, 'x', $3, $4, $5, $6)`,
        [B, urgency, `w${i}`, status, at, status === "sent" ? at : null],
      );
    const r = await pg.query<{ s: { unanswered: number; stuck: number } }>(
      "select v4.watch_signals($1, $2) s",
      [B, NOW.toISOString()],
    );
    expect(r.rows[0]!.s).toEqual({ unanswered: 0, stuck: 2 });
  });
});

describe("прогон и дело", () => {
  it("раз в час; упавшая проба — одно дело bot_silent в час, следующий час — новое", async () => {
    const db = svc();
    const down = async () => false;
    const first = await watchShop(db, C, NOW, down);
    expect(first).toEqual({ ok: false, probeOk: false, unanswered: 0, stuck: 0 });
    // через 10 минут — ещё рано
    expect(await watchShop(db, C, new Date(NOW.getTime() + 10 * 60_000), down)).toBeNull();
    expect(await silentCases(C)).toBe(1);
    // тот же час, но 56 минут спустя (10:20 → 11:16) — новый час, новое дело
    const later = new Date(NOW.getTime() + 56 * 60_000);
    expect((await watchShop(db, C, later, down))?.ok).toBe(false);
    expect(await silentCases(C)).toBe(2);
    // магазин ожил — дела не прибавляется
    const ok = await watchShop(db, C, new Date(later.getTime() + 60 * 60_000), async () => true);
    expect(ok?.ok).toBe(true);
    expect(await silentCases(C)).toBe(2);
  });

  it("повтор записи в тот же час — дело не задваивается", async () => {
    const at = "2026-12-13T15:05:00Z";
    for (let i = 0; i < 2; i++) await pg.query("select v4.watch_record($1, false, $2)", [A, at]);
    const r = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'bot_silent' and dedupe_key = 'watch:2026-12-13T15'",
      [A],
    );
    expect(r.rows[0]!.n).toBe(1);
  });

  it("три покупателя без ответа — плохо даже при живой пробе", async () => {
    const at = new Date("2026-12-14T09:00:00Z");
    for (let i = 0; i < 3; i++)
      await say(B, await buyerOf(B), "buyer", new Date(at.getTime() - 30 * 60_000).toISOString());
    const w = await watchShop(svc(), B, at, async () => true);
    expect(w).toMatchObject({ ok: false, probeOk: true, unanswered: 3 });
  });

  it("чужой магазин из-под арендатора — отказ", async () => {
    const db = pgliteV4(pg, { botId: A });
    await expect(db.call("watch_record", { p_bot_id: B, p_probe_ok: true })).rejects.toThrow();
  });
});

describe("сводка для страницы статуса", () => {
  it("только числа за последние 2 часа: магазины, с перебоями, время последнего сбоя", async () => {
    const at = new Date("2026-12-14T09:30:00Z");
    const r = await pg.query<{ s: Record<string, unknown> }>("select v4.watch_summary($1) s", [
      at.toISOString(),
    ]);
    // за 2 часа до 09:30 14.12 был только прогон B в 09:00 (плохо)
    expect(r.rows[0]!.s).toMatchObject({ shops: 1, failing: 1 });
    expect(String(r.rows[0]!.s.last_fail_at)).toContain("2026-12-14");
    expect(Object.keys(r.rows[0]!.s).sort()).toEqual(["failing", "last_fail_at", "shops"]);
  });
});

describe("проба каталога", () => {
  it("магазин с товаром собирает первый экран", async () => {
    const db = pgliteV4(pg, { botId: A });
    const p = await saveProduct(db, { botId: A, title: "Курс", kind: "file", priceMinor: 500_000 });
    expect(p.ok).toBe(true);
    expect(await probeCatalog(db, A)).toBe(true);
  });
});
