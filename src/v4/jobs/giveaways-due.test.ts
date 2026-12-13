import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enterGiveaway, listGiveaways, saveGiveaway } from "../core/giveaways";
import { touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { runV4Cron, type V4CronDeps } from "./cron.server";

/**
 * Розыгрыш по сроку (этап 8, пара крона v3 `giveaways`). Приём кончился —
 * крон tick сам выбирает победителей, победителям уходит уведомление, продавцу
 * одно дело «Розыгрыш завершён». Второй проход и два крона сразу итог не
 * меняют и второго дела не открывают; сотрудник не побеждает; до срока и с
 * выключенным модулем крон розыгрыш не трогает.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000008a1";
const NOW = Date.parse("2026-12-13T08:00:00Z");
const ENDS = "2026-12-14T08:00:00.000Z";
const AFTER = Date.parse("2026-12-14T08:05:00Z");
let pg: PGlite;

function deps(at: number, modules = true, staff: string[] = []): V4CronDeps {
  return {
    db: pgliteV4(pg),
    botIds: [A],
    shops: async () => [],
    appUrl: "https://frogflow.tech/",
    operator: null,
    moduleOn: (_b, key) => (key === "giveaways" ? modules : false),
    giveawayStaff: async () => staff,
    now: () => at,
  };
}

async function people(n: number, prefix: string) {
  const out: string[] = [];
  for (let i = 0; i < n; i++)
    out.push(
      await touchBuyer(pgliteV4(pg), {
        botId: A,
        channel: "telegram",
        externalId: `${prefix}${i}`,
        name: `Участник ${i}`,
      }),
    );
  return out;
}

async function giveaway(title: string, winners: number, entrants: string[]) {
  const made = await saveGiveaway(
    pgliteV4(pg, { botId: A }),
    A,
    { title, prize: "Набор", endsAt: ENDS, winners },
    "seller",
    new Date(NOW),
  );
  if (!made.ok) throw new Error(made.reason);
  for (const b of entrants)
    await enterGiveaway(
      pgliteV4(pg, { botId: A }),
      { botId: A, giveawayId: made.id, buyerId: b },
      new Date(NOW),
    );
  return made.id;
}

const statusOf = async (id: string) =>
  (await listGiveaways(pgliteV4(pg), A)).find((g) => g.id === id)!;
const count = async (sql: string, args: unknown[]) =>
  (await pg.query<{ n: number }>(sql, args)).rows[0]!.n;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("розыгрыш по сроку в кроне v4", () => {
  it("до срока не трогает; после срока — победители, уведомления, одно дело продавцу", async () => {
    const id = await giveaway("Зима", 2, await people(5, "w-"));
    await runV4Cron("tick", deps(NOW));
    expect((await statusOf(id)).status).toBe("open");

    const [r1, r2] = await Promise.all([
      runV4Cron("tick", deps(AFTER)),
      runV4Cron("tick", deps(AFTER)),
    ]);
    expect(Number(r1.giveawaysDrawn) + Number(r2.giveawaysDrawn)).toBe(1);
    const g = await statusOf(id);
    expect(g.status).toBe("drawn");
    expect(g.result?.winners).toHaveLength(2);
    expect(
      await count(
        "select count(*)::int n from v4.notifications where bot_id = $1 and kind = 'giveaway_won' and dedupe_key like $2",
        [A, `giveaway_won:${id}:%`],
      ),
    ).toBe(2);
    expect(
      await count(
        "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'giveaway' and dedupe_key = $2",
        [A, `giveaway:${id}`],
      ),
    ).toBe(1);

    const again = await runV4Cron("tick", deps(AFTER + 60_000));
    expect(again.giveawaysDrawn).toBe(0);
    expect((await statusOf(id)).result?.winners).toEqual(g.result?.winners);
  });

  it("сотрудник не побеждает", async () => {
    const [staff, other] = await people(2, "s-");
    const ext = (
      await pg.query<{ external_id: string }>(
        "select external_id from v4.buyer_channels where buyer_id = $1",
        [staff],
      )
    ).rows[0]!.external_id;
    const id = await giveaway("Сотрудники", 2, [staff!, other!]);
    await runV4Cron("tick", deps(AFTER, true, [ext]));
    expect((await statusOf(id)).result?.winners).toEqual([other]);
  });

  it("модуль выключен — розыгрыш ждёт", async () => {
    const id = await giveaway("Без модуля", 1, await people(2, "m-"));
    const r = await runV4Cron("tick", deps(AFTER, false));
    expect(r.giveawaysDrawn).toBe(0);
    expect((await statusOf(id)).status).toBe("open");
  });
});
