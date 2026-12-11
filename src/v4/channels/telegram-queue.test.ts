import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runV4Cron, type V4CronDeps } from "../jobs/cron.server";
import { pgliteV4, v4Db } from "../test/pg";
import { drainTelegram, enqueueTelegram, TELEGRAM_IN } from "./telegram-queue";

/**
 * Вебхук Telegram для v4 отвечает до хода магазина (разбор 4.6): апдейт — задача
 * telegram_in, повтор доставки задачу не задваивает, фон выполняет ход один раз,
 * сбой хода — повтор через минуту, а недожитое фоном добирает крон v4 «jobs».
 */
const A = "a8a8a8a8-0000-4000-8000-0000000000f1";
const B = "b8b8b8b8-0000-4000-8000-0000000000f2";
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
      [TELEGRAM_IN, key],
    )
  ).rows[0];

const upd = (id: number, text = "привет") => ({
  update_id: id,
  message: { chat: { id: 7 }, text },
});

describe("очередь входящих Telegram (v4)", () => {
  it("повтор доставки не задваивает; фон делает ход один раз; без update_id — не ставим", async () => {
    expect(await enqueueTelegram(svc(), A, upd(1))).toBe(true);
    expect(await enqueueTelegram(svc(), A, upd(1))).toBe(false);
    expect(await enqueueTelegram(svc(), A, { message: { text: "x" } })).toBeNull();
    expect(await enqueueTelegram(svc(), A, { update_id: "1" })).toBeNull();
    const seen: Array<{ botId: string; text: string }> = [];
    const go = async (botId: string, u: unknown) => {
      seen.push({ botId, text: (u as ReturnType<typeof upd>).message.text });
    };
    const r = await drainTelegram(svc(), A, go);
    expect(r.done).toBe(1);
    expect(seen).toEqual([{ botId: A, text: "привет" }]);
    expect((await status(`${A}:1`))?.status).toBe("done");
    expect((await drainTelegram(svc(), A, go)).done).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it("фон берёт только свой магазин; сбой хода — повтор через минуту", async () => {
    await enqueueTelegram(svc(), B, upd(10));
    await enqueueTelegram(svc(), A, upd(2));
    const r = await drainTelegram(svc(), A, async () => {
      throw new Error("Telegram 502");
    });
    expect(r.retried).toBe(1);
    expect(await status(`${A}:2`)).toEqual({ status: "queued", attempts: 1 });
    expect((await status(`${B}:10`))?.status).toBe("queued");
  });

  it("фон не дожил — крон v4 «jobs» добирает апдейт и делает ход", async () => {
    await enqueueTelegram(svc(), B, upd(11, "есть курс?"));
    const done: string[] = [];
    const deps: V4CronDeps = {
      db: svc(),
      botIds: [A, B],
      shops: async () => [],
      appUrl: "https://frogflow.tech",
      operator: null,
      telegramInbound: async (botId, u) => {
        done.push(`${botId}:${(u as { update_id: number }).update_id}`);
      },
    };
    await runV4Cron("jobs", deps);
    expect(done).toContain(`${B}:10`);
    expect(done).toContain(`${B}:11`);
    expect((await status(`${B}:11`))?.status).toBe("done");
    // Без обработчика задачи ждут, а не теряются.
    await enqueueTelegram(svc(), B, upd(12));
    await runV4Cron("jobs", { ...deps, telegramInbound: undefined });
    expect((await status(`${B}:12`))?.status).toBe("queued");
  });

  it("маршрут вебхука ставит апдейт v4 в очередь после лимита и не делает ход внутри запроса", () => {
    const route = readFileSync("src/routes/api/telegram.$botId.ts", "utf8");
    expect(route).not.toContain("dispatchV4Telegram");
    expect(route.indexOf("telegramInboundAllowed")).toBeLessThan(
      route.indexOf("queueV4Telegram(tenant, update)"),
    );
    expect(route).toContain('runInBackground(queued.run, "telegram.v4")');
  });
});
