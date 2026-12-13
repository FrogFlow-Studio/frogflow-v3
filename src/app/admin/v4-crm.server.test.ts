import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { crmLog, setCrmHook } from "@/v4/core/crm";
import { pingV4Crm } from "./v4-crm.server";

/** «Проверить вебхук» v4 (128): подпись и заголовки как у события, не чаще раза в 10 с, итог в журнале. */
const A = "a9a9a9a9-0000-4000-8000-00000000a128";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const ctx = { tenant: { id: A } } as never;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("проверка вебхука v4", () => {
  it("без адреса — «сначала сохраните»; с адресом — ping с подписью; второй сразу — «подождите»", async () => {
    await expect(pingV4Crm(ctx, { db: db() })).rejects.toThrow("Сначала сохраните");
    await setCrmHook(db(), A, { url: "https://example.com/h", secret: "k", events: ["placed"] });
    const calls: { headers: Record<string, string>; body: string }[] = [];
    const r = await pingV4Crm(ctx, {
      db: db(),
      post: async (_u, headers, body) => {
        calls.push({ headers, body });
        return { ok: true, status: 200 };
      },
    });
    expect(r).toEqual({ ok: true, status: 200 });
    expect(calls[0]!.headers["x-frogflow-event"]).toBe("ping");
    expect(calls[0]!.headers["x-frogflow-signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(JSON.parse(calls[0]!.body)).toMatchObject({ event: "ping", shop_id: A });
    await expect(
      pingV4Crm(ctx, { db: db(), post: async () => ({ ok: true, status: 200 }) }),
    ).rejects.toThrow("10 секунд");
    expect((await crmLog(db(), A)).rows.map((x) => [x.event, x.status])).toEqual([["ping", "ok"]]);
  });
});
