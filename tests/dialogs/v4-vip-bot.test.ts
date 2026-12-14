import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Tenant } from "@/core/tenant/types";
import { createOrder, recordPayment } from "@/v4/core/money/money";
import { clubInviteHandler } from "@/v4/jobs/club-chat";
import { setClubChat } from "@/v4/seller/streams";
import { pgliteV4, v4Db } from "@/v4/test/pg";

/**
 * VIP-бот магазина v4 (план 14.12, часть 1, шаг 8). Откуда: 199 из 208
 * участников VIP у трёх магазинов писали только VIP-боту v3. Путь через
 * настоящий маршрут вебхука VIP-бота: /start → «продолжите в основном боте»
 * со ссылкой; гость входит в чат клуба по ссылке участника → VIP-бот банит и
 * разбанивает, продавцу одно уведомление; тот же апдейт повторно — ничего;
 * вошёл сам участник — впускаем. Подменены только внешние двери.
 */

const BOT = "f0f0f0f0-0000-4000-8000-000000000392";
const CHAT = "-1003920003920";
let pg: PGlite;
let club = "";
type Call = { token: string; method: string; p: Record<string, unknown> };
const calls: Call[] = [];
const claimed = new Set<number>();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
}));
vi.mock("@/config/env", () => ({
  env: () => ({ WEBHOOK_SECRET: "platform-secret", TELEGRAM_API_BASE: undefined }),
}));
vi.mock("@/lib/preview", () => ({ previewWebhookResponse: () => null }));
vi.mock("@/lib/background", () => ({ runInBackground: async (t: () => Promise<void>) => t() }));
vi.mock("@/core/db/client.server", () => ({
  tenantDb: (botId: string) => ({ __bot: botId }),
  serviceDb: () => ({ __svc: true }),
}));
vi.mock("@/v4/core/db", async (orig) => {
  const real = await orig<typeof import("@/v4/core/db")>();
  return {
    ...real,
    postgrestV4Db: (c: { __bot?: string }) =>
      c.__bot ? pgliteV4(pg, { botId: c.__bot }) : pgliteV4(pg),
  };
});
vi.mock("@/channels/telegram/dedupe", () => ({
  claimTelegramUpdate: async (_c: unknown, id: number) => {
    if (claimed.has(id)) return false;
    claimed.add(id);
    return true;
  },
}));
vi.mock("@/channels/telegram/api", async (orig) => {
  const real = await orig<typeof import("@/channels/telegram/api")>();
  return {
    ...real,
    telegramApi: (token: string) => ({
      call: async (method: string, p?: Record<string, unknown>) => {
        calls.push({ token, method, p: p ?? {} });
        return { ok: true, result: true };
      },
      fileUrl: (f: string) => f,
    }),
  };
});

const tenant = {
  id: BOT,
  name: "Клуб ресниц",
  vertical: "courses",
  modules: { vip: true, courses: true },
  settings: {
    served_by: "v4",
    telegram: { username: "lash_main_bot" },
    vip: { token_enc: "enc", username: "lash_vip_bot" },
  },
} as unknown as Tenant;

vi.mock("@/core/tenant/resolve.server", () => ({
  resolveTenant: async () => tenant,
  tenantContext: (t: Tenant) => ({
    tenant: t,
    appUrl: "https://frogflow.tech",
    timezone: "Asia/Almaty",
    db: {},
    secrets: { telegramToken: () => "11:main", vipToken: () => "22:vip" },
  }),
}));

const { Route } = await import("@/routes/api/telegram.$botId.vip");
const { vipWebhookSecret } = await import("@/channels/telegram/vip-webhook-setup.server");
type Post = (a: { request: Request; params: { botId: string } }) => Promise<Response>;
const post = (Route as unknown as { options: { server: { handlers: { POST: Post } } } }).options
  .server.handlers.POST;
const vipHook = (update: unknown) =>
  post({
    request: new Request(`https://app.test/api/telegram/${BOT}/vip`, {
      method: "POST",
      headers: {
        "x-telegram-bot-api-secret-token": vipWebhookSecret(BOT, "platform-secret"),
      },
      body: JSON.stringify(update),
    }),
    params: { botId: BOT },
  });

let updateId = 5000;
const join = (userId: number, linkName: string) => ({
  update_id: ++updateId,
  chat_member: {
    chat: { id: Number(CHAT) },
    old_chat_member: { status: "left" },
    new_chat_member: { status: "member", user: { id: userId, first_name: "Гость" } },
    invite_link: { name: linkName },
  },
});
const kickedNotes = async () =>
  (
    await pg.query(
      "select params from v4.notifications where bot_id = $1 and kind = 'club_join_kicked'",
      [BOT],
    )
  ).rows;

/** Участник купил клуб: доступ и одноразовая ссылка «access <8 знаков>». */
async function member(ext: string): Promise<string> {
  const db = pgliteV4(pg, { botId: BOT });
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', 'Айгерим') returning id",
      [BOT],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', $2, $3)",
    [BOT, ext, b],
  );
  const o = await createOrder(db, {
    botId: BOT,
    buyerId: b,
    country: "KZ",
    productIds: [club],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  const p = await recordPayment(db, {
    botId: BOT,
    orderId: o.value.id,
    amountMinor: o.value.totalMinor,
    currency: "KZT",
    method: "transfer",
    externalRef: `vip-${ext}`,
    by: "t",
  });
  if (!p.ok) throw new Error(p.code);
  const access = (
    await pg.query<{ id: string }>("select id from v4.access where order_id = $1", [o.value.id])
  ).rows[0]!.id;
  const invite = clubInviteHandler({
    db: pgliteV4(pg),
    telegram: () =>
      ({
        call: async <T>() => ({ ok: true, result: { invite_link: "https://t.me/+x" } }) as T,
        fileUrl: (f: string) => f,
      }) as never,
  });
  await invite(
    {
      id: 1,
      botId: BOT,
      kind: "club_invite",
      payload: { access_id: access },
      attempts: 0,
    } as never,
    new AbortController().signal,
  );
  return access;
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [BOT]);
  club = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, term) values ($1, 'Клуб ресниц', 'club', 500000, '30 days') returning id",
      [BOT],
    )
  ).rows[0]!.id;
  const r = await setClubChat(pgliteV4(pg, { botId: BOT }), {
    botId: BOT,
    productId: club,
    chatId: CHAT,
    by: "s",
  });
  if (!r.ok) throw new Error(r.code);
}, 60_000);
afterAll(async () => pg?.close());

describe("диалог v4: VIP-бот магазина", () => {
  it("/start VIP-боту — ответ VIP-ботом со ссылкой в основной бот, без продажи", async () => {
    calls.length = 0;
    const res = await vipHook({
      update_id: ++updateId,
      message: {
        message_id: 1,
        chat: { id: 7001, type: "private" },
        from: { id: 7001, language_code: "ru" },
        text: "/start",
      },
    });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.token).toBe("22:vip");
    expect(calls[0]!.method).toBe("sendMessage");
    expect(JSON.stringify(calls[0]!.p)).toContain("https://t.me/lash_main_bot?start=src_vip");
    expect(await pg.query("select 1 from v4.orders where bot_id = $1", [BOT])).toMatchObject({
      rows: [],
    });
  });

  it("гость по ссылке участника — VIP-бот банит и разбанивает, продавцу одно уведомление", async () => {
    const access = await member("7002");
    const link = `access ${access.slice(0, 8)}`;
    calls.length = 0;
    const update = join(9002, link);
    expect((await vipHook(update)).status).toBe(200);
    expect(calls.map((c) => `${c.token} ${c.method}`)).toEqual([
      "22:vip banChatMember",
      "22:vip unbanChatMember",
    ]);
    expect(calls[0]!.p).toMatchObject({ chat_id: Number(CHAT), user_id: 9002 });
    expect(await kickedNotes()).toHaveLength(1);

    // Telegram прислал тот же апдейт ещё раз — ни бана, ни второго уведомления.
    calls.length = 0;
    await vipHook(update);
    expect(calls).toEqual([]);
    expect(await kickedNotes()).toHaveLength(1);

    // Вошёл сам участник по своей ссылке — впускаем.
    await vipHook(join(7002, link));
    expect(calls).toEqual([]);
  });
});
