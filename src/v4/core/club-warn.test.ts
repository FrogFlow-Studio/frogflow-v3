import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import {
  CLUB_WARN_DEFAULT,
  clubWarnDays,
  clubWarnFromV3,
  setClubWarnDays,
  validClubWarnDays,
} from "./club-warn";

/**
 * Напоминания о продлении клуба по дням продавца (164), как VIP v3: у живых
 * магазинов 14.12 стоят 3 и 1, 6 и 2. Первое — ключ renew:, второе — renew2:.
 */

const A = "aaaaaaaa-0000-4000-8000-0000000000d1";
const B = "bbbbbbbb-0000-4000-8000-0000000000d2";
const C = "cccccccc-0000-4000-8000-0000000000d3";
const DAY = 86_400_000;
let pg: PGlite;
const asA = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);

let clubA: string;
let clubC: string;

async function club(bot: string) {
  return (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, club_chat_id, term) values ($1, 'VIP-клуб', 'club', 500000, '-100777', '30 days') returning id",
      [bot],
    )
  ).rows[0]!.id;
}
/** Участник клуба со сроком до `ends`. */
async function member(bot: string, productId: string, ends: Date) {
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country) values ($1, 'KZ') returning id",
      [bot],
    )
  ).rows[0]!.id;
  return (
    await pg.query<{ id: string }>(
      "insert into v4.access (bot_id, buyer_id, product_id, kind, source, starts_at, ends_at, created_by) values ($1, $2, $3, 'club', 'migration', now() - interval '20 days', $4, 'migration') returning id",
      [bot, b, productId, ends.toISOString()],
    )
  ).rows[0]!.id;
}
const tick = (at: Date) => pg.query("select v4.expire_access($1)", [at.toISOString()]);
const keys = async (accessId: string) =>
  (
    await pg.query<{ dedupe_key: string }>(
      "select dedupe_key from v4.notifications where dedupe_key like '%' || $1 order by id",
      [accessId],
    )
  ).rows.map((r) => r.dedupe_key.replace(accessId, ""));

beforeAll(async () => {
  pg = await v4Db();
  await pg.query(
    "insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT'), ($3, 'KZT')",
    [A, B, C],
  );
  clubA = await club(A);
  clubC = await club(C);
}, 60_000);
afterAll(async () => pg.close());

describe("дни напоминаний", () => {
  it("по умолчанию 3 и 1, как в v3", async () => {
    expect(await clubWarnDays(asA(), A)).toEqual({ first: 3, second: 1 });
    expect(CLUB_WARN_DEFAULT).toEqual({ first: 3, second: 1 });
  });

  it("продавец ставит 6 и 2, неверные дни не записываются", async () => {
    expect(await setClubWarnDays(asA(), { botId: A, first: 6, second: 2 })).toEqual({
      ok: true,
      value: { first: 6, second: 2 },
    });
    expect(await clubWarnDays(asA(), A)).toEqual({ first: 6, second: 2 });
    for (const bad of [
      { first: 0, second: null },
      { first: 31, second: null },
      { first: 3, second: 3 },
      { first: 3, second: 0 },
      { first: 2.5, second: null },
    ]) {
      expect(await setClubWarnDays(asA(), { botId: A, ...bad })).toEqual({
        ok: false,
        code: "bad_days",
      });
    }
    // в обход проверки TS база тоже не пишет
    const raw = await pg.query<{ set_club_warn_days: boolean }>(
      "select v4.set_club_warn_days($1, 3, 5)",
      [A],
    );
    expect(raw.rows[0]!.set_club_warn_days).toBe(false);
    expect(await clubWarnDays(asA(), A)).toEqual({ first: 6, second: 2 });
    await setClubWarnDays(asA(), { botId: A, first: 3, second: 1 });
  });

  it("чужой магазин не меняется", async () => {
    await expect(setClubWarnDays(asA(), { botId: B, first: 5, second: null })).rejects.toBeTruthy();
    expect(await clubWarnDays(svc(), B)).toEqual({ first: 3, second: 1 });
  });

  it("проверка в TS совпадает с базой", () => {
    expect(validClubWarnDays({ first: 1, second: null })).toBe(true);
    expect(validClubWarnDays({ first: 30, second: 29 })).toBe(true);
    expect(validClubWarnDays({ first: 1, second: 1 })).toBe(false);
  });
});

describe("напоминания в тике", () => {
  it("3 и 1: первое за 3 дня, второе за 1, каждое один раз", async () => {
    const ends = new Date(Date.now() + 10 * DAY);
    const id = await member(A, clubA, ends);
    await tick(new Date(ends.getTime() - 4 * DAY));
    expect(await keys(id)).toEqual([]);
    await tick(new Date(ends.getTime() - 2.5 * DAY));
    await tick(new Date(ends.getTime() - 2 * DAY));
    expect(await keys(id)).toEqual(["renew:"]);
    await tick(new Date(ends.getTime() - 0.5 * DAY));
    await tick(new Date(ends.getTime() - 0.4 * DAY));
    expect(await keys(id)).toEqual(["renew:", "renew2:"]);
  });

  it("вошёл уже внутри второго срока — только второе", async () => {
    const ends = new Date(Date.now() + 10 * DAY);
    const id = await member(A, clubA, ends);
    await tick(new Date(ends.getTime() - 0.5 * DAY));
    expect(await keys(id)).toEqual(["renew2:"]);
  });

  it("второго нет — одно напоминание", async () => {
    await setClubWarnDays(svc(), { botId: C, first: 5, second: null });
    const ends = new Date(Date.now() + 10 * DAY);
    const id = await member(C, clubC, ends);
    await tick(new Date(ends.getTime() - 4.5 * DAY));
    await tick(new Date(ends.getTime() - 0.5 * DAY));
    expect(await keys(id)).toEqual(["renew:"]);
  });
});

describe("перенос из v3 (vip_warn_days, vip_warn_days_2)", () => {
  it("значения живых магазинов и правило v3", () => {
    expect(clubWarnFromV3("3", "1")).toEqual({ first: 3, second: 1 });
    expect(clubWarnFromV3("6", "2")).toEqual({ first: 6, second: 2 });
    expect(clubWarnFromV3(null, null)).toEqual({ first: 3, second: 1 });
    expect(clubWarnFromV3("abc", "")).toEqual({ first: 3, second: 1 });
    // второе не меньше первого — first − 1, как resolveWarnWindows
    expect(clubWarnFromV3("4", "7")).toEqual({ first: 4, second: 3 });
    // первое 1 — второго нет
    expect(clubWarnFromV3("1", "1")).toEqual({ first: 1, second: null });
    expect(clubWarnFromV3("90", "2")).toEqual({ first: 30, second: 2 });
  });
});
