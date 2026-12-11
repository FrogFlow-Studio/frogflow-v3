import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ZernioConversation } from "@/channels/zernio/api.server";
import { ZernioApiError } from "@/channels/zernio/errors";
import type { ZernioInboxMessage } from "@/channels/zernio/inbox-types";
import type { Tenant } from "@/core/tenant/types";
import { runV4Cron } from "../jobs/cron.server";
import { pgliteV4, v4Db } from "../test/pg";
import { pollV4Inbox, type V4InboxDeps } from "./inbox-poll.server";
import { enqueueZernio, ZERNIO_IN } from "./zernio-queue";

/**
 * Добор пропущенных вебхуков Zernio для v4 (разбор 5.9): последнее входящее без
 * ответа встаёт в ту же очередь zernio_in, что и вебхук, по id сообщения — поздний
 * вебхук его не задваивает, а крон «jobs» делает ход магазина.
 */
const A = "a7a7a7a7-0000-4000-8000-0000000000c1";
const B = "b7b7b7b7-0000-4000-8000-0000000000c2";
let pg: PGlite;
const svc = () => pgliteV4(pg);
const NOW = Date.parse("2026-12-11T12:00:00Z");
const ago = (sec: number) => new Date(NOW - sec * 1000).toISOString();

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
}, 60_000);
afterAll(async () => pg?.close());

const shop = (id: string) =>
  ({
    id,
    status: "active",
    modules: { instagram: true },
    settings: {
      served_by: "v4",
      zernio: {
        account_ids: [`acc-${id}`],
        accounts: [{ id: `acc-${id}`, platform: "instagram" }],
      },
    },
  }) as unknown as Tenant;

function inbox(convos: Record<string, ZernioInboxMessage[]>, fail?: unknown): V4InboxDeps {
  return {
    listConversations: async () => {
      if (fail) throw fail;
      return Object.keys(convos).map((id): ZernioConversation => ({
        id,
        participantId: `p-${id}`,
        updatedTime: ago(100),
      }));
    },
    tail: async (_acc, convo) => convos[convo] ?? [],
  };
}

const jobs = async (bot: string) =>
  (
    await pg.query<{ dedupe_key: string; payload: { message: { text: string } } }>(
      "select dedupe_key, payload from v4.jobs where kind = $1 and bot_id = $2 order by id",
      [ZERNIO_IN, bot],
    )
  ).rows;

describe("опрос ящика Zernio для v4 (5.9)", () => {
  it("пропущенное входящее встаёт в очередь один раз; отвеченное и свежее — нет", async () => {
    const deps = inbox({
      missed: [
        {
          id: "z1",
          platformMessageId: "mid-1",
          direction: "incoming",
          message: "есть в наличии?",
          createdAt: ago(120),
          sender: { id: "ig-buyer" },
        } as ZernioInboxMessage,
      ],
      answered: [
        { id: "z2", direction: "incoming", message: "привет", createdAt: ago(300) },
        { id: "z3", direction: "outgoing", message: "Здравствуйте!", createdAt: ago(200) },
      ],
      fresh: [{ id: "z4", direction: "incoming", message: "ау", createdAt: ago(30) }],
    });
    const r = await pollV4Inbox(svc(), [shop(A)], deps, {
      deadline: Date.now() + 10_000,
      now: NOW,
    });
    expect(r[A]).toMatchObject({ queued: 1, skipped: { answered: 1, grace: 1 } });
    expect((await jobs(A)).map((j) => j.dedupe_key)).toEqual([`${A}:msg:mid-1`]);
    expect((await jobs(A))[0]!.payload.message.text).toBe("есть в наличии?");
    // Второй проход — то же сообщение уже стоит.
    const again = await pollV4Inbox(svc(), [shop(A)], deps, {
      deadline: Date.now() + 10_000,
      now: NOW,
    });
    expect(again[A]).toMatchObject({ queued: 0, skipped: { already_queued: 1 } });
    // Поздний вебхук того же сообщения задачу не задваивает.
    const webhook = {
      id: "evt-late",
      event: "message.received",
      message: {
        id: "z1",
        platformMessageId: "mid-1",
        direction: "incoming",
        text: "есть в наличии?",
      },
    };
    expect(await enqueueZernio(svc(), A, webhook)).toBe(false);
    expect(await jobs(A)).toHaveLength(1);
  });

  it("429 Zernio останавливает опрос остальных магазинов в этот запуск", async () => {
    const limited = new ZernioApiError("429", { status: 429, retryAfterSec: 30 });
    const r = await pollV4Inbox(svc(), [shop(B), shop(A)], inbox({}, limited), {
      deadline: Date.now() + 10_000,
      now: NOW,
    });
    expect(r[B]).toEqual({ skipped: "zernio rate limit, 30 s" });
    expect(r[A]).toEqual({ skipped: "zernio rate limit, 30 s" });
  });

  it("крон v4 «inbox» зовёт опрос, без опрашивающего — пропускает", async () => {
    const base = {
      db: svc(),
      botIds: [A],
      shops: async () => [],
      appUrl: "https://frogflow.tech",
      operator: null,
    };
    expect(await runV4Cron("inbox", base)).toEqual({ shops: 1, skipped: "no poller" });
    expect(
      await runV4Cron("inbox", { ...base, pollInbox: async () => ({ [A]: { queued: 2 } }) }),
    ).toEqual({ shops: 1, [A]: { queued: 2 } });
  });
});
