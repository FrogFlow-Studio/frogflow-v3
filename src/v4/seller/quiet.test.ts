import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimNotifications } from "../core/cases/cases";
import { pgliteV4, v4Db } from "../test/pg";
import { runMorning } from "../jobs/morning";
import { checkQuiet, readSellerQuiet, saveSellerQuiet } from "./quiet";

/**
 * Тихие часы и отпуск (057): уведомление продавцу в тишину не берётся в отправку и
 * уходит, когда тишина кончилась; покупателю — сразу; через полночь; отпуск по
 * дату включительно; утренняя сводка ждёт; чужой магазин не меняется; ввод проверен.
 */
const A = "a7a7a7a7-0000-4000-8000-000000005701";
const B = "b7b7b7b7-0000-4000-8000-000000005702";
let pg: PGlite;
const almatyHour = () => new Date(Date.now() + 5 * 3600_000).getUTCHours();
const almatyDay = (n = 0) =>
  new Date(Date.now() + 5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query(
      "insert into v4.shops (bot_id, base_currency, timezone) values ($1, 'KZT', 'Asia/Almaty')",
      [bot],
    );
}, 60_000);
afterAll(async () => pg?.close());

const notify = (audience: string, key: string) =>
  pg.query("select v4.notify($1, $2, 'now', 'case_opened:seller_request', $3)", [A, audience, key]);
const quiet = async (now: string) =>
  (await pg.query<{ q: boolean }>("select v4.seller_quiet($1, $2) as q", [A, now])).rows[0]!.q;

describe("тихие часы и отпуск продавца", () => {
  it("ввод: оба часа или ни одного, разные; дата ГГГГ-ММ-ДД", () => {
    expect(checkQuiet({ quietFrom: 22, quietTo: null, awayUntil: null })).toBeNull();
    expect(checkQuiet({ quietFrom: 8, quietTo: 8, awayUntil: null })).toBeNull();
    expect(checkQuiet({ quietFrom: 24, quietTo: 8, awayUntil: null })).toBeNull();
    expect(checkQuiet({ quietFrom: null, quietTo: null, awayUntil: "31.12.2026" })).toBeNull();
    expect(checkQuiet({ quietFrom: 22, quietTo: 8, awayUntil: " " })).toEqual({
      quietFrom: 22,
      quietTo: 8,
      awayUntil: null,
    });
  });

  it("через полночь 22 → 8 по Алматы: 23:00 и 07:00 тихо, 08:00 и 21:00 — нет", async () => {
    const r = await saveSellerQuiet(pgliteV4(pg, { botId: A }), A, {
      quietFrom: 22,
      quietTo: 8,
      awayUntil: null,
    });
    expect(r).toEqual({ ok: true });
    expect(await quiet("2026-12-01T18:00:00Z")).toBe(true); // 23:00
    expect(await quiet("2026-12-01T02:00:00Z")).toBe(true); // 07:00
    expect(await quiet("2026-12-01T03:00:00Z")).toBe(false); // 08:00
    expect(await quiet("2026-12-01T16:00:00Z")).toBe(false); // 21:00
    expect(await readSellerQuiet(pgliteV4(pg, { botId: A }), A)).toMatchObject({
      quietFrom: 22,
      quietTo: 8,
      awayUntil: null,
    });
  });

  it("в тишину продавцу не уходит, покупателю — уходит; тишина кончилась — продавцу уходит", async () => {
    const h = almatyHour();
    const db = pgliteV4(pg, { botId: A });
    await saveSellerQuiet(db, A, { quietFrom: h, quietTo: (h + 1) % 24, awayUntil: null });
    await notify("seller", "q-seller");
    await notify("buyer", "q-buyer");
    const first = await claimNotifications(pgliteV4(pg), "now", 50, [A]);
    expect(first.map((n) => n.audience)).toEqual(["buyer"]);
    await saveSellerQuiet(db, A, { quietFrom: null, quietTo: null, awayUntil: null });
    const later = await claimNotifications(pgliteV4(pg), "now", 50, [A]);
    expect(later.map((n) => n.audience)).toEqual(["seller"]);
  });

  it("отпуск до сегодня включительно — тихо, вчера — нет; утренняя сводка ждёт", async () => {
    const db = pgliteV4(pg, { botId: A });
    await saveSellerQuiet(db, A, { quietFrom: null, quietTo: null, awayUntil: almatyDay(0) });
    expect(await quiet(new Date().toISOString())).toBe(true);
    const sent: string[] = [];
    const morningAt = Date.parse(`${almatyDay(0)}T05:00:00Z`); // 10:00 Алматы этого дня
    const r = await runMorning({
      db: pgliteV4(pg),
      botIds: [A],
      panelUrl: "https://x/admin/v4-today",
      now: () => morningAt,
      target: () => ({ lang: "ru", send: async (t) => (sent.push(t), "sent") }),
    });
    expect(r).toMatchObject({ held: 1, sent: 0 });
    expect(
      (await pg.query("select 1 from v4.morning_digests where bot_id = $1", [A])).rows,
    ).toEqual([]);
    await saveSellerQuiet(db, A, { quietFrom: null, quietTo: null, awayUntil: almatyDay(-1) });
    expect(await quiet(new Date().toISOString())).toBe(false);
  });

  it("чужой магазин под ролью арендатора не меняется", async () => {
    const r = await saveSellerQuiet(pgliteV4(pg, { botId: A }), B, {
      quietFrom: 1,
      quietTo: 2,
      awayUntil: null,
    });
    expect(r).toEqual({ ok: false, code: "no_shop" });
    expect(await readSellerQuiet(pgliteV4(pg), B)).toMatchObject({ quietFrom: null });
  });
});
