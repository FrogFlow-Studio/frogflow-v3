import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { pgliteV4, v4Db } from "@/v4/test/pg";

/**
 * Мастер каналов у магазина v4 (142): тестовое сообщение ищется в очереди v4
 * (задача zernio_in), а не в журнале zernio_logs — туда входящие v4 не пишутся.
 */

const A = "aaaaaaaa-0000-4000-8000-000000000142";
const B = "bbbbbbbb-0000-4000-8000-000000000142";
let pg: PGlite;

vi.mock("@/v4/core/db", async (orig) => {
  const real = await orig<typeof import("@/v4/core/db")>();
  return {
    ...real,
    v4DbOf: (ctx: { tenant: { id: string } }) => pgliteV4(pg, { botId: ctx.tenant.id }),
  };
});

const ctxOf = (id: string) =>
  ({ tenant: { id, settings: { served_by: "v4" } } }) as unknown as TenantContext;

const event = (platform: string, outgoing: boolean, n: number) => ({
  id: `ev-${platform}-${outgoing}-${n}`,
  event: "message.received",
  account: { platform, id: "acc-1" },
  message: {
    id: `m${n}`,
    text: "тест",
    direction: outgoing ? "outgoing" : "incoming",
    sender: { id: "u1" },
    platform,
  },
});

async function job(bot: string, payload: unknown, at: string) {
  await pg.query(
    `insert into v4.jobs (bot_id, kind, dedupe_key, payload, created_at)
     values ($1, 'zernio_in', $2, $3, $4)`,
    [bot, `${bot}:${(payload as { id: string }).id}`, JSON.stringify(payload), at],
  );
}

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => pg?.close());

describe("мастер каналов у магазина v4", () => {
  it("видит входящее своей площадки после начала шага; исходящее, старое и чужое — нет", async () => {
    const { v4TestMessageSeen } = await import("./wizard.server");
    await job(A, event("instagram", false, 1), "2026-12-13T09:00:00Z");
    await job(A, event("instagram", true, 2), "2026-12-13T10:05:00Z");
    await job(A, event("whatsapp", false, 3), "2026-12-13T10:06:00Z");
    await job(B, event("instagram", false, 4), "2026-12-13T10:07:00Z");
    const since = "2026-12-13T10:00:00Z";
    expect(await v4TestMessageSeen(ctxOf(A), "instagram", since)).toBeNull();
    const seen = await v4TestMessageSeen(ctxOf(A), "whatsapp", since);
    expect(seen && new Date(seen).toISOString()).toBe("2026-12-13T10:06:00.000Z");
    await job(A, event("instagram", false, 5), "2026-12-13T10:08:00Z");
    expect(await v4TestMessageSeen(ctxOf(A), "instagram", since)).toBeTruthy();
  });

  it("за 200 исходящими входящее находится: чтение идёт страницами до конца", async () => {
    const { v4TestMessageSeen } = await import("./wizard.server");
    const C = "cccccccc-0000-4000-8000-000000000142";
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [C]);
    for (let i = 0; i < 250; i++)
      await job(C, event("instagram", true, 1000 + i), "2026-12-13T11:00:00Z");
    await job(C, event("instagram", false, 2000), "2026-12-13T11:01:00Z");
    expect(await v4TestMessageSeen(ctxOf(C), "instagram", "2026-12-13T10:59:00Z")).toBeTruthy();
  });

  it("чужой магазин — отказ базы", async () => {
    await expect(
      pgliteV4(pg, { botId: B }).call("zernio_inbound_since", {
        p_bot_id: A,
        p_since: "2026-12-13T00:00:00Z",
        p_after_id: 0,
      }),
    ).rejects.toThrow(/foreign_bot/);
  });
});
