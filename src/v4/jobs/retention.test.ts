import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { pruneV4Queues } from "./retention";

/**
 * Срок хранения очередей v4 (120). Удаляются только отработанные входящие
 * старше 14 дней, старые заявки входящих и корзины с сайта (155); свежие, не отработанные и задания
 * других видов (выдача — ключ «один раз») остаются. Порция меньше остатка —
 * чистка идёт до конца несколькими вызовами.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000012a1";
const NOW = new Date("2026-12-31T00:00:00Z");
const OLD = "2026-12-01T00:00:00Z";
const FRESH = "2026-12-25T00:00:00Z";
let pg: PGlite;

async function job(kind: string, key: string, status: string, at: string) {
  await pg.query(
    `insert into v4.jobs (bot_id, kind, dedupe_key, status, created_at, done_at)
     values ($1, $2, $3, $4, $5, case when $4 = 'done' then $5::timestamptz end)`,
    [A, kind, key, status, at],
  );
}
const keys = async () =>
  (await pg.query<{ k: string }>("select dedupe_key k from v4.jobs order by dedupe_key")).rows.map(
    (r) => r.k,
  );

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("срок хранения очередей v4", () => {
  it("старые отработанные входящие уходят, остальное остаётся", async () => {
    for (let i = 0; i < 5; i++) await job("telegram_in", `tg-old-${i}`, "done", OLD);
    await job("zernio_in", "zi-old", "done", OLD);
    await job("telegram_in", "tg-fresh", "done", FRESH);
    await job("telegram_in", "tg-queued-old", "queued", OLD);
    await job("telegram_in", "tg-failed-old", "failed", OLD);
    await job("deliver", "deliver-old", "done", OLD);
    await pg.query(
      `insert into v4.inbound_claims (bot_id, channel, external_id, created_at)
       values ($1, 'telegram', 'c-old', $2), ($1, 'telegram', 'c-fresh', $3)`,
      [A, OLD, FRESH],
    );
    // Корзины с сайта (155): просроченные 14+ дней назад уходят, свежая остаётся.
    await pg.query(
      `insert into v4.cart_handoffs (token_sha256, bot_id, items, expires_at, claimed_at)
       values (repeat('a', 64), $1, '[{"id":"x","q":1}]', $2, null),
              (repeat('b', 64), $1, '[{"id":"x","q":1}]', $2, $2),
              (repeat('c', 64), $1, '[{"id":"x","q":1}]', $3, null)`,
      [A, OLD, FRESH],
    );

    const r = await pruneV4Queues(pgliteV4(pg), { now: NOW, limit: 2 });
    expect(r).toEqual({ jobs: 6, claims: 1, handoffs: 2, done: true });
    expect(await keys()).toEqual(["deliver-old", "tg-failed-old", "tg-fresh", "tg-queued-old"]);
    expect(
      (await pg.query<{ e: string }>("select external_id e from v4.inbound_claims")).rows,
    ).toEqual([{ e: "c-fresh" }]);
    expect(
      (await pg.query<{ t: string }>("select left(token_sha256, 1) t from v4.cart_handoffs")).rows,
    ).toEqual([{ t: "c" }]);

    expect(await pruneV4Queues(pgliteV4(pg), { now: NOW })).toEqual({
      jobs: 0,
      claims: 0,
      handoffs: 0,
      done: true,
    });
  });
});
