import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import { createOrder, recordPayment } from "../core/money/money";
import { setClubChat } from "../seller/streams";
import { pgliteV4, v4Db } from "../test/pg";
import { clubInviteHandler } from "./club-chat";
import { clubLinkPrefix, guardClubJoin, joinerLabel, type ClubJoinUpdate } from "./club-join";
import { notificationLine } from "./notify";

/**
 * Вход в чат клуба по чужой ссылке (170) на настоящем пути: оплата → ссылка
 * «access <8 знаков>» → chat_member. Вошёл владелец — впускаем; чужой — бан и
 * разбан, продавцу одно уведомление; у чужого свой доступ к клубу — впускаем;
 * не наша ссылка и админ — не трогаем; основной бот не админ — исключает VIP-бот;
 * не исключили — продавцу «исключите сами».
 */
const A = "a7a7a7a7-0000-4000-8000-000000007001";
const CHAT = "-1001112223334";
let pg: PGlite;
let club = "";
let n = 0;

type Call = { method: string; p: Record<string, unknown>; bot: string };
let calls: Call[] = [];
const bot = (
  name: string,
  answer: (method: string) => TgResult | null = () => null,
): TelegramApi => ({
  call: async <T>(method: string, p?: unknown) => {
    calls.push({ method, p: p as Record<string, unknown>, bot: name });
    const a = answer(method);
    if (a) return a as TgResult<T>;
    if (method === "createChatInviteLink") {
      n += 1;
      return { ok: true, result: { invite_link: `https://t.me/+j${n}` } } as TgResult<T>;
    }
    return { ok: true, result: true } as TgResult<T>;
  },
  fileUrl: (f) => f,
});
const notAdmin = (m: string): TgResult | null =>
  m === "banChatMember" || m === "unbanChatMember"
    ? { ok: false, error_code: 400, description: "Bad Request: not enough rights" }
    : null;

async function buyer(ext: string) {
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', $2) returning id",
      [A, `Ученик ${ext}`],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', $2, $3)",
    [A, ext, b],
  );
  return b;
}

/** Купить клуб и выдать ссылку в чат: id доступа. */
async function invited(ext: string, ref: string) {
  const db = pgliteV4(pg, { botId: A });
  const b = await buyer(ext);
  const o = await createOrder(db, {
    botId: A,
    buyerId: b,
    country: "KZ",
    productIds: [club],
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
  const access = (
    await pg.query<{ id: string }>("select id from v4.access where order_id = $1", [o.value.id])
  ).rows[0]!.id;
  const invite = clubInviteHandler({ db: pgliteV4(pg), telegram: () => bot("main") });
  await invite(
    { id: 1, botId: A, kind: "club_invite", payload: { access_id: access }, attempts: 0 } as never,
    new AbortController().signal,
  );
  return access;
}

const join = (userId: number, linkName: string | undefined, status = "member"): ClubJoinUpdate => ({
  chat: { id: Number(CHAT) },
  old_chat_member: { status: "left" },
  new_chat_member: { status, user: { id: userId, first_name: "Гость", username: `u${userId}` } },
  ...(linkName ? { invite_link: { name: linkName } } : {}),
});
const linkOf = (access: string) => `access ${access.slice(0, 8)}`;
const sellerNotes = async () =>
  (
    await pg.query<{ kind: string; params: Record<string, unknown> }>(
      "select kind, params from v4.notifications where bot_id = $1 and audience = 'seller' and kind = 'club_join_kicked' order by id",
      [A],
    )
  ).rows;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  club = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, term) values ($1, 'Клуб ресниц', 'club', 500000, '30 days') returning id",
      [A],
    )
  ).rows[0]!.id;
  expect(
    await setClubChat(pgliteV4(pg, { botId: A }), {
      botId: A,
      productId: club,
      chatId: CHAT,
      by: "s",
    }),
  ).toEqual({ ok: true });
}, 60_000);
afterAll(async () => pg?.close());

describe("вход в чат клуба по чужой ссылке", () => {
  it("имя ссылки и подпись гостя", () => {
    expect(clubLinkPrefix("access 1A2b3c4D")).toBe("1a2b3c4d");
    expect(clubLinkPrefix("vip-1a2b3c4d")).toBeNull();
    expect(clubLinkPrefix(undefined)).toBeNull();
    expect(joinerLabel({ id: 5, username: "eve" })).toBe("@eve, id 5");
    expect(joinerLabel({ id: 6, first_name: "Ева" })).toBe("Ева, id 6");
  });

  it("владелец — впускаем; чужой — бан, разбан и одно уведомление продавцу", async () => {
    const access = await invited("8001", "j-1");
    const deps = { db: pgliteV4(pg), botId: A, bots: [bot("main")] };
    calls = [];
    expect(await guardClubJoin(deps, join(8001, linkOf(access)))).toBe("allow");
    expect(calls).toEqual([]);

    expect(await guardClubJoin(deps, join(9001, linkOf(access)))).toBe("kicked");
    expect(calls.map((c) => c.method)).toEqual(["banChatMember", "unbanChatMember"]);
    expect(calls[0]!.p).toMatchObject({ chat_id: Number(CHAT), user_id: 9001 });
    expect(calls[1]!.p).toMatchObject({ only_if_banned: true });
    // Повтор обновления — второго уведомления нет.
    await guardClubJoin(deps, join(9001, linkOf(access)));
    const notes = await sellerNotes();
    expect(notes).toHaveLength(1);
    expect(notes[0]!.params).toMatchObject({
      title: "Клуб ресниц",
      owner: "Ученик 8001",
      who: "@u9001, id 9001",
      kicked: true,
    });
    const line = notificationLine(
      {
        id: 1,
        botId: A,
        audience: "seller",
        kind: "club_join_kicked",
        params: notes[0]!.params,
      } as never,
      "ru",
    );
    expect(line).toContain("«Клуб ресниц»");
    expect(line).toContain("Ученик 8001");
    expect(line).toContain("@u9001, id 9001");
    expect(line).toContain("Его исключили");
  });

  it("у вошедшего свой живой доступ к клубу — не трогаем", async () => {
    const a = await invited("8002", "j-2");
    await invited("8003", "j-3");
    calls = [];
    const deps = { db: pgliteV4(pg), botId: A, bots: [bot("main")] };
    expect(await guardClubJoin(deps, join(8003, linkOf(a)))).toBe("allow");
    expect(calls).toEqual([]);
  });

  it("не наша ссылка, админ, чужой чат — не трогаем", async () => {
    const a = await invited("8004", "j-4");
    calls = [];
    const deps = { db: pgliteV4(pg), botId: A, bots: [bot("main")] };
    expect(await guardClubJoin(deps, join(9002, "ссылка продавца"))).toBe("ignore");
    expect(await guardClubJoin(deps, join(9002, undefined))).toBe("ignore");
    expect(await guardClubJoin(deps, join(9002, linkOf(a), "administrator"))).toBe("ignore");
    expect(
      await guardClubJoin(deps, { ...join(9002, linkOf(a)), chat: { id: -1009999999999 } }),
    ).toBe("ignore");
    expect(calls).toEqual([]);
  });

  it("основной бот не админ — исключает VIP-бот; никто не смог — «исключите сами»", async () => {
    const a = await invited("8005", "j-5");
    calls = [];
    expect(
      await guardClubJoin(
        { db: pgliteV4(pg), botId: A, bots: [bot("main", notAdmin), bot("vip")] },
        join(9003, linkOf(a)),
      ),
    ).toBe("kicked");
    expect(calls.map((c) => `${c.bot}:${c.method}`)).toEqual([
      "main:banChatMember",
      "vip:banChatMember",
      "main:unbanChatMember",
      "vip:unbanChatMember",
    ]);

    const b = await invited("8006", "j-6");
    expect(
      await guardClubJoin(
        { db: pgliteV4(pg), botId: A, bots: [bot("main", notAdmin)] },
        join(9004, linkOf(b)),
      ),
    ).toBe("kick_failed");
    const last = (await sellerNotes()).at(-1)!;
    expect(last.params).toMatchObject({ kicked: false, who: "@u9004, id 9004" });
    expect(
      notificationLine(
        {
          id: 2,
          botId: A,
          audience: "seller",
          kind: "club_join_kicked",
          params: last.params,
        } as never,
        "kk",
      ),
    ).toContain("шығару мүмкін болмады");
  });
});
