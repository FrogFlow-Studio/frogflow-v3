import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runV4Cron, type V4CronDeps } from "../jobs/cron.server";
import { pgliteV4, v4Db } from "../test/pg";
import { drainZernio, enqueueZernio, ZERNIO_IN } from "./zernio-queue";

/**
 * Вебхук Zernio для v4 отвечает до хода магазина: событие — задача zernio_in,
 * повтор доставки задачу не задваивает, фон выполняет ход один раз, сбой хода —
 * повтор через минуту, а недожитое фоном добирает крон v4 «jobs».
 */
const A = "a9a9a9a9-0000-4000-8000-0000000000e1";
const B = "b9b9b9b9-0000-4000-8000-0000000000e2";
let pg: PGlite;
const svc = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
}, 60_000);
afterAll(async () => pg?.close());

const status = async (key: string) =>
  (
    await pg.query<{ status: string; attempts: number }>(
      "select status, attempts from v4.jobs where kind = $1 and dedupe_key = $2",
      [ZERNIO_IN, key],
    )
  ).rows[0];

describe("очередь входящих Zernio (v4)", () => {
  it("повтор доставки не задваивает; фон делает ход один раз; без id — не ставим", async () => {
    const ev = { id: "evt-1", event: "message.received", message: { text: "привет" } };
    expect(await enqueueZernio(svc(), A, ev)).toBe(true);
    expect(await enqueueZernio(svc(), A, ev)).toBe(false);
    expect(await enqueueZernio(svc(), A, { event: "message.received" })).toBeNull();
    const seen: Array<{ botId: string; text: string }> = [];
    const go = async (botId: string, p: unknown) => {
      seen.push({ botId, text: (p as typeof ev).message.text });
    };
    const r = await drainZernio(svc(), A, go);
    expect(r.done).toBe(1);
    expect(seen).toEqual([{ botId: A, text: "привет" }]);
    expect((await status(`${A}:evt-1`))?.status).toBe("done");
    expect((await drainZernio(svc(), A, go)).done).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it("фон берёт только свой магазин; сбой хода — повтор через минуту", async () => {
    await enqueueZernio(svc(), B, { id: "evt-b" });
    await enqueueZernio(svc(), A, { id: "evt-2" });
    const r = await drainZernio(svc(), A, async () => {
      throw new Error("Zernio 502");
    });
    expect(r.retried).toBe(1);
    expect(await status(`${A}:evt-2`)).toEqual({ status: "queued", attempts: 1 });
    expect((await status(`${B}:evt-b`))?.status).toBe("queued");
    const later = await pg.query<{ run_at: string }>(
      "select run_at from v4.jobs where dedupe_key = $1",
      [`${A}:evt-2`],
    );
    expect(Date.parse(later.rows[0]!.run_at)).toBeGreaterThan(Date.now() + 30_000);
  });

  it("фон не дожил — крон v4 «jobs» добирает событие и делает ход", async () => {
    await enqueueZernio(svc(), B, { id: "evt-b2", message: { text: "есть курс?" } });
    const done: string[] = [];
    const deps: V4CronDeps = {
      db: svc(),
      botIds: [A, B],
      shops: async () => [],
      appUrl: "https://frogflow.tech",
      operator: null,
      inbound: async (botId, p) => {
        done.push(`${botId}:${(p as { id: string }).id}`);
      },
    };
    await runV4Cron("jobs", deps);
    expect(done).toContain(`${B}:evt-b`);
    expect(done).toContain(`${B}:evt-b2`);
    expect((await status(`${B}:evt-b2`))?.status).toBe("done");
    // Без обработчика (inbound не задан) задачи ждут, а не теряются.
    await enqueueZernio(svc(), B, { id: "evt-b3" });
    await runV4Cron("jobs", { ...deps, inbound: undefined });
    expect((await status(`${B}:evt-b3`))?.status).toBe("queued");
  });
});

describe("ключ задачи zernio_in (5.9)", () => {
  it("входящее сообщение — по id сообщения, остальное — по id события", async () => {
    const { zernioEventKey } = await import("./zernio-queue");
    const incoming = (id: string) => ({
      id,
      event: "message.received",
      message: { id: "z9", platformMessageId: "mid-9", direction: "incoming" },
    });
    expect(zernioEventKey(incoming("evt-1"))).toBe("msg:mid-9");
    expect(zernioEventKey(incoming("evt-2"))).toBe(zernioEventKey(incoming("evt-1")));
    expect(
      zernioEventKey({
        id: "evt-3",
        event: "message.received",
        message: { id: "z", direction: "outgoing" },
      }),
    ).toBe("evt-3");
    expect(zernioEventKey({ id: "evt-4", event: "comment.received" })).toBe("evt-4");
    expect(zernioEventKey({ event: "comment.received" })).toBeNull();
  });
});
