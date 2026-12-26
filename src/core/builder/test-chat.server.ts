import type { TenantContext } from "@/core/tenant/resolve.server";
import { readDraft } from "./build/draft.server";
import type { BotStore, Commit, Job, Row, StoredRow } from "./engine";
import { loadSpec } from "./live.server";
import type { BotSpec } from "./spec";
import { builderStore } from "./store.server";

/**
 * Проверочная ссылка t.me/<бот>?start=test_<код>: чат, который по ней вошёл, говорит с
 * черновиком, остальные клиенты с запущенной версией. Разговор, записи, занятое время и номера
 * пробы лежат в тех же таблицах под приставкой «test:», поэтому живых данных она не касается.
 */
export const TEST_PREFIX = "test:";
export const TEST_ARG = "test_";
const FIRST_START_ROW = 900_000_000_000;

const mine = (x: string) => `${TEST_PREFIX}${x}`;
const bare = (x: string) => (x.startsWith(TEST_PREFIX) ? x.slice(TEST_PREFIX.length) : x);

/** Действующая проверочная ссылка магазина. */
export function activeTest(
  settings: TenantContext["tenant"]["settings"],
  now = Date.now(),
): { token: string; until: string } | null {
  const t = settings.builder_test;
  return t && Date.parse(t.until) > now ? t : null;
}

/** Хранилище пробы. Начальные строки таблиц берутся из черновика: он ещё не опубликован. */
export function testStore(base: BotStore, spec: BotSpec): BotStore {
  const start = (table: string): StoredRow[] =>
    ((spec.tables[table]?.rows ?? []) as Row[]).map((row, i) => ({
      id: String(FIRST_START_ROW + i),
      row,
    }));
  const toJob = (j: Job): Job => ({ ...j, key: mine(j.key), chatId: mine(j.chatId) });
  return {
    async getConversation(chatId) {
      const c = await base.getConversation(mine(chatId));
      return c && { ...c, chatId };
    },
    commit: (c: Commit) =>
      base.commit({
        ...c,
        conv: { ...c.conv, chatId: mine(c.conv.chatId) },
        rows: c.rows.map((r) => ({ ...r, table: mine(r.table) })),
        updates: c.updates.map((u) => ({ ...u, table: mine(u.table) })),
        jobs: c.jobs.map((j) =>
          j.op === "put" ? { op: "put", job: toJob(j.job) } : { op: "cancel", key: mine(j.key) },
        ),
      }),
    async listRecords(table, { offset, limit }) {
      const own = start(table);
      const head = own.slice(offset, offset + limit);
      if (head.length === limit) return head;
      const rest = await base.listRecords(mine(table), {
        offset: Math.max(0, offset - own.length),
        limit: limit - head.length,
      });
      return [...head, ...rest];
    },
    async getRecord(table, recordId) {
      const own = start(table).find((r) => r.id === recordId);
      return own ? own.row : base.getRecord(mine(table), recordId);
    },
    async findRows(table, id) {
      return [
        ...start(table).flatMap((r) => (String(r.row.id) === id ? [r.row] : [])),
        ...(await base.findRows(mine(table), id)),
      ];
    },
    claim: (key, owner) => base.claim(mine(key), owner),
    release: (key, owner) => base.release(mine(key), owner),
    async claimedKeys(prefix) {
      return new Set([...(await base.claimedKeys(mine(prefix)))].map(bare));
    },
    ownerOf: (key) => base.ownerOf(mine(key)),
    nextSeq: (name) => base.nextSeq(mine(name)),
    restoreJob: (job) => base.restoreJob(toJob(job)),
    async dueJobs(now, limit) {
      return (await base.dueJobs(now, limit, TEST_PREFIX)).map((j) => ({
        ...j,
        key: bare(j.key),
        chatId: bare(j.chatId),
      }));
    },
    takeJob: (key, at) => base.takeJob(mine(key), at),
  };
}

const doorKey = (chat: string) => `test:on:${chat}`;

/** Впустить чат в пробу или выпустить из неё. */
export async function enterTest(ctx: TenantContext, chat: string, token: string): Promise<void> {
  const store = builderStore(ctx);
  const was = await store.ownerOf(doorKey(chat));
  if (was && was !== token) await store.release(doorKey(chat), was);
  await store.claim(doorKey(chat), token);
}

export async function leaveTest(ctx: TenantContext, chat: string, token: string): Promise<void> {
  await builderStore(ctx).release(doorKey(chat), token);
}

/** Говорит ли этот чат с черновиком. Пока ссылки нет, в базу не ходит. */
export async function inTest(ctx: TenantContext, chat: string): Promise<boolean> {
  const t = activeTest(ctx.tenant.settings);
  return t !== null && (await builderStore(ctx).ownerOf(doorKey(chat))) === t.token;
}

/** Черновик и хранилище пробы; null — проба не идёт или черновика уже нет. */
export async function testBot(
  ctx: TenantContext,
): Promise<{ spec: BotSpec; store: BotStore } | null> {
  if (!activeTest(ctx.tenant.settings)) return null;
  const spec = (await readDraft(ctx)).draft?.built?.spec;
  return spec ? { spec, store: testStore(builderStore(ctx), spec) } : null;
}

/** Кто отвечает этому клиенту: черновик в пробе или запущенная версия. null — никто. */
export async function botFor(
  ctx: TenantContext,
  chat: string,
): Promise<{ spec: BotSpec; store: BotStore } | null> {
  if (await inTest(ctx, chat)) {
    const test = await testBot(ctx);
    if (test) return test;
  }
  const version = ctx.tenant.settings.builder?.live_version;
  return version ? { spec: await loadSpec(ctx, version), store: builderStore(ctx) } : null;
}
