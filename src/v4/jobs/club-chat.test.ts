import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import { createOrder, recordPayment } from "../core/money/money";
import { addStream, setClubChat, setStreamChat } from "../seller/streams";
import { pgliteV4, v4Db } from "../test/pg";
import { runV4Cron, type V4CronDeps, type V4Shop } from "./cron.server";

/**
 * Закрытый чат клуба и потока (068) на настоящем пути: оплата клуба ставит
 * club_invite, крон «jobs» создаёт одноразовую ссылку и шлёт её ученику один раз
 * (повтор и два крона — второй ссылки нет); у потока свой чат важнее чата клуба;
 * продление новым заказом второй ссылки не шлёт; без чата — тихо; ссылку не
 * создали — «failed», ученику ничего; отзыв доступа — бан и разбан, при другом
 * живом доступе — остаётся в чате.
 */
const A = "a6a6a6a6-0000-4000-8000-000000006801";
const CLUB_CHAT = "-1001234567890";
const STREAM_CHAT = "-1009876543210";
let pg: PGlite;
let club = "";
let bare = "";

type Call = { method: string; p: Record<string, unknown> };
let calls: Call[] = [];
let failLink = false;
let n = 0;

function deps(): V4CronDeps {
  const telegram: TelegramApi = {
    call: async <T>(method: string, p?: unknown) => {
      calls.push({ method, p: p as Record<string, unknown> });
      if (method === "createChatInviteLink") {
        if (failLink) return { ok: false, description: "not enough rights" } as TgResult<T>;
        n += 1;
        return { ok: true, result: { invite_link: `https://t.me/+link${n}` } } as TgResult<T>;
      }
      return { ok: true, result: true } as TgResult<T>;
    },
    fileUrl: (f) => f,
  };
  const shop: V4Shop = {
    botId: A,
    telegram,
    zernio: { instagram: null, whatsapp: null },
    sellerChatIds: [],
    sellerLang: "ru",
  };
  return {
    db: pgliteV4(pg),
    botIds: [A],
    shops: async () => [shop],
    appUrl: "https://frogflow.tech/",
    operator: null,
    sendInbox: async (): Promise<SendResult> => ({ ok: true }),
  };
}

async function student(ext: string, language = "ru") {
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', $2) returning id",
      [A, language],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', $2, $3)",
    [A, ext, b],
  );
  return b;
}

async function buy(buyerId: string, productId: string, ref: string) {
  const db = pgliteV4(pg, { botId: A });
  const o = await createOrder(db, {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [productId],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  const p = await recordPayment(db, {
    botId: A,
    orderId: o.value.id,
    amountMinor: o.value.totalMinor,
    currency: "KZT",
    method: "transfer",
    externalRef: ref,
    by: "t",
  });
  if (!p.ok) throw new Error(p.code);
  return (
    await pg.query<{ id: string }>(
      "select id from v4.access where order_id = $1 order by created_at, id",
      [o.value.id],
    )
  ).rows[0]!.id;
}

const member = async (accessId: string) =>
  (
    await pg.query<{ chat_id: string; invite_status: string | null; remove_status: string | null }>(
      "select chat_id, invite_status, remove_status from v4.club_members where access_id = $1",
      [accessId],
    )
  ).rows[0] ?? null;
const sentTo = (chat: string) =>
  calls.filter(
    (c) =>
      c.method === "sendMessage" &&
      String(c.p.chat_id) === chat &&
      String(c.p.text).includes("https://t.me/+link"),
  );

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const add = async (title: string) =>
    (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, term) values ($1, $2, 'club', 500000, '30 days') returning id",
        [A, title],
      )
    ).rows[0]!.id;
  club = await add("Ресницы: клуб");
  bare = await add("Клуб без чата");
  const db = pgliteV4(pg, { botId: A });
  expect(await setClubChat(db, { botId: A, productId: club, chatId: "чат", by: "s" })).toEqual({
    ok: false,
    code: "bad_chat",
  });
  expect(await setClubChat(db, { botId: A, productId: club, chatId: CLUB_CHAT, by: "s" })).toEqual({
    ok: true,
  });
}, 60_000);
afterAll(async () => pg?.close());

describe("закрытый чат клуба", () => {
  it("оплата → одна одноразовая ссылка; повтор и два крона — второй нет", async () => {
    calls = [];
    const b = await student("7001", "kk");
    const access = await buy(b, club, "cc-1");
    const [x, y] = await Promise.all([runV4Cron("jobs", deps()), runV4Cron("jobs", deps())]);
    expect(Number(x.done) + Number(y.done)).toBeGreaterThanOrEqual(1);
    await runV4Cron("jobs", deps());
    const links = calls.filter((c) => c.method === "createChatInviteLink");
    expect(links).toHaveLength(1);
    expect(links[0]!.p).toMatchObject({ chat_id: CLUB_CHAT, member_limit: 1 });
    const sent = sentTo("7001");
    expect(sent).toHaveLength(1);
    expect(String(sent[0]!.p.text)).toContain("«Ресницы: клуб» жабық чатына");
    expect(String(sent[0]!.p.text)).toContain("https://t.me/+link");
    expect(await member(access)).toMatchObject({ chat_id: CLUB_CHAT, invite_status: "sent" });
    // Задача уже сделана; если бы она пришла снова — отметка не даст второй ссылки.
    await pg.query(
      "update v4.jobs set status = 'queued', run_at = now() where kind = 'club_invite'",
    );
    await runV4Cron("jobs", deps());
    expect(sentTo("7001")).toHaveLength(1);
  });

  it("продление новым заказом — второй ссылки нет; отзыв старого — остаётся в чате", async () => {
    const b = (
      await pg.query<{ buyer_id: string }>(
        "select buyer_id from v4.buyer_channels where external_id = '7001'",
      )
    ).rows[0]!.buyer_id;
    const first = (
      await pg.query<{ id: string }>(
        "select id from v4.access where buyer_id = $1 order by created_at, id",
        [b],
      )
    ).rows[0]!.id;
    calls = [];
    await buy(b, club, "cc-3");
    await runV4Cron("jobs", deps());
    expect(sentTo("7001")).toHaveLength(0);
    await pg.query("select v4.revoke_access($1, $2, 'ошибка', 's')", [A, first]);
    await runV4Cron("jobs", deps());
    expect(calls.some((c) => c.method === "banChatMember")).toBe(false);
    expect((await member(first))?.remove_status).toBe("skipped");
  });

  it("отзыв доступа — бан и сразу разбан, отметка removed; повтор не банит снова", async () => {
    const b = await student("7003");
    const access = await buy(b, club, "cc-4");
    await runV4Cron("jobs", deps());
    calls = [];
    await pg.query("select v4.revoke_access($1, $2, 'возврат', 's')", [A, access]);
    await runV4Cron("jobs", deps());
    expect(calls.map((c) => c.method)).toEqual([
      "revokeChatInviteLink",
      "banChatMember",
      "unbanChatMember",
    ]);
    expect(calls[1]!.p).toMatchObject({ chat_id: CLUB_CHAT, user_id: 7003 });
    expect(calls[2]!.p).toMatchObject({ only_if_banned: true });
    expect((await member(access))?.remove_status).toBe("removed");
    calls = [];
    await pg.query(
      "update v4.jobs set status = 'queued', run_at = now() where kind = 'club_remove'",
    );
    await runV4Cron("jobs", deps());
    expect(calls.some((c) => c.method === "banChatMember")).toBe(false);
  });

  it("без чата — тихо; ссылку не создали — failed, ученику ничего", async () => {
    calls = [];
    const b = await student("7004");
    const access = await buy(b, bare, "cc-5");
    await runV4Cron("jobs", deps());
    expect(calls.some((c) => c.method === "createChatInviteLink")).toBe(false);
    expect(sentTo("7004")).toHaveLength(0);
    expect(await member(access)).toBeNull();

    failLink = true;
    const c = await student("7005");
    const other = await buy(c, club, "cc-6");
    await runV4Cron("jobs", deps());
    failLink = false;
    expect(sentTo("7005")).toHaveLength(0);
    expect((await member(other))?.invite_status).toBe("failed");
  });
  it("у потока свой чат — ссылка в чат потока", async () => {
    calls = [];
    const db = pgliteV4(pg, { botId: A });
    const s = await addStream(db, {
      botId: A,
      productId: club,
      title: "Декабрь",
      startsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      enrollUntil: null,
      by: "s",
    });
    if (!s.ok) throw new Error(s.code);
    expect(
      await setStreamChat(db, { botId: A, streamId: s.id, chatId: STREAM_CHAT, by: "s" }),
    ).toEqual({ ok: true });
    const b = await student("7002");
    const access = await buy(b, club, "cc-2");
    await runV4Cron("jobs", deps());
    expect(calls.find((c) => c.method === "createChatInviteLink")?.p.chat_id).toBe(STREAM_CHAT);
    expect(sentTo("7002")).toHaveLength(1);
    expect((await member(access))?.chat_id).toBe(STREAM_CHAT);
  });
});
