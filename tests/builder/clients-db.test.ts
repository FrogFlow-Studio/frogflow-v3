import { createHmac } from "node:crypto";
import { PostgrestClient } from "@supabase/postgrest-js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import { moneyReport, refundPayment } from "@/app/admin/builder-money.server";
import { builderRows } from "@/app/admin/builder-rows.server";
import { telegramApi } from "@/channels/telegram/api";
import { handleTelegramUpdate } from "@/channels/telegram/handle-update";
import {
  builderReply,
  runBuilderJobsFor,
  sendMailTest,
} from "@/channels/telegram/builder/handle.server";
import type { TelegramUpdate } from "@/channels/telegram/types";
import {
  chatLog,
  CHAT_LOG,
  clientRows,
  countAudience,
  eraseClient,
  getClient,
  listClients,
  logChat,
  patchClient,
  pruneChatLog,
  visits,
} from "@/core/builder/clients.server";
import { bookedEvents } from "@/core/builder/calendar.server";
import { channelPost } from "@/core/builder/channel-post";
import { postToChannel } from "@/channels/telegram/builder/channel-post.server";
import { serviceEvent } from "@/channels/telegram/builder/inbound.server";
import { funnelOf, sourcesOf } from "@/core/builder/clients";
import { builderDb } from "@/core/builder/db";
import type { MailBody } from "@/core/builder/mail";
import {
  cancelMail,
  getMail,
  jobsLeft,
  listMails,
  mailHits,
  removeMail,
  saveMail,
  startMail,
} from "@/core/builder/mail.server";
import { publishSpec } from "@/core/builder/publish.server";
import { validateSpec, type BotSpec } from "@/core/builder/spec";
import type { Db } from "@/core/db/client.server";
import { mintTenantJwt } from "@/core/tenant/jwt";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { builderRpc } from "../e2e/builder-rpc";
import { startPgStub, stubDb } from "../e2e/pg-stub";

/**
 * Клиенты, переписка и рассылки от сообщения в Telegram до базы. В обычном прогоне база
 * подставная (tests/e2e/pg-stub), в scripts/builder-db-test.sh тот же файл идёт на настоящих
 * PostgreSQL и PostgREST. Подменена только сеть до Telegram.
 */
const REAL = process.env.BUILDER_TEST_API ?? "";
const SECRET = process.env.BUILDER_TEST_SECRET ?? "local-test-secret-local-test-secret-0000";
const PORT = 45871;
const API = REAL || `http://127.0.0.1:${PORT}/rest/v1`;
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

const holder = vi.hoisted(() => ({ service: null as unknown }));
vi.mock("@/core/db/client.server", async (orig) => ({
  ...(await orig<typeof import("@/core/db/client.server")>()),
  serviceDb: () => holder.service,
}));
const reported: string[] = [];
vi.mock("@/lib/errors", async (orig) => ({
  ...(await orig<typeof import("@/lib/errors")>()),
  reportError: async (e: unknown) => void reported.push(e instanceof Error ? e.message : String(e)),
}));

const b64 = (s: string) => Buffer.from(s).toString("base64url");
function roleJwt(role: string) {
  const head = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify({ role }))}`;
  return `${head}.${createHmac("sha256", SECRET).update(head).digest("base64url")}`;
}
const connect = (token: string) =>
  new PostgrestClient(API, { headers: { Authorization: `Bearer ${token}` } }) as unknown as Db;
const service = connect(roleJwt("service_role"));
holder.service = service;

const spec: BotSpec = (() => {
  const ru = (text: string) => ({ ru: text, kk: text });
  const r = validateSpec({
    specVersion: 1,
    bot: { name: "Студия", languages: ["ru", "kk"], defaultLanguage: "ru" },
    start: "hello",
    commands: { sale: "sale", book: "slot" },
    links: { promo: { go: "sale" } },
    events: [{ code: "delivered", go: "came", fields: ["order"] }],
    tags: { vip: "Постоянный", hot: "Горячий" },
    tables: {
      requests: {
        label: ru("Заявки"),
        fields: {
          id: { type: "text", label: ru("Номер") },
          name: { type: "text", label: ru("Имя") },
        },
      },
    },
    steps: {
      hello: { type: "message", text: ru("Здравствуйте!"), next: "name" },
      name: { type: "ask", text: ru("Как вас зовут?"), input: "text", saveAs: "who", next: "keep" },
      keep: { type: "save", table: "requests", values: { name: "{who}" }, next: "mark" },
      mark: { type: "tag", add: ["vip"], next: "bye" },
      bye: { type: "end", text: ru("Спасибо, {who}") },
      sale: { type: "end", text: ru("Скидка ваша, {who}") },
      came: { type: "end", text: ru("Заказ {event.order} доставлен") },
      slot: { type: "block", block: "booking.slots", params: {}, next: "bye", onFail: "bye" },
    },
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.spec;
})();

type Sent = {
  method: string;
  chat_id: string;
  text?: string;
  caption?: string;
  reply_markup?: { inline_keyboard: Array<Array<{ text: string; callback_data?: string }>> };
};
const sent: Sent[] = [];
let answer: (p: Sent) => Response | null = () => null;
const texts = (chat: number) =>
  sent.filter((m) => String(m.chat_id) === String(chat)).map((m) => m.text ?? m.caption);
const refuse = (code: number, description: string, more = {}) =>
  new Response(JSON.stringify({ ok: false, error_code: code, description, ...more }), {
    status: code,
  });

const ctxOf = (id: string) =>
  ({
    tenant: {
      id,
      status: "active",
      ownerTelegramId: null,
      modules: {},
      settings: { served_by: "v2", builder: { live_version: 1 } },
    },
    timezone: "Asia/Almaty",
    db: connect(mintTenantJwt(id, SECRET)),
    secrets: { telegramToken: () => "T" },
  }) as unknown as TenantContext;
const ctx = ctxOf(A);
const api = telegramApi("T");
let n = 0;
const send = (u: Omit<TelegramUpdate, "update_id">) =>
  handleTelegramUpdate(ctx, api, { update_id: ++n, ...u } as TelegramUpdate);
const say = (id: number, text: string) =>
  send({
    message: {
      message_id: 1,
      chat: { id, type: "private" },
      from: { id, first_name: `Клиент ${id}`, language_code: "ru" },
      text,
    },
  } as never);
const press = (id: number, data: string, markup?: unknown) =>
  send({
    callback_query: {
      id: "q",
      data,
      from: { id },
      message: { message_id: 9, chat: { id }, reply_markup: markup },
    },
  } as never);
const cron = () => runBuilderJobsFor(ctx, api, 1);
/** Клиент прошёл бота до конца: назвал имя и получил метку. */
const visit = async (id: number, name: string, start = "/start") => {
  await say(id, start);
  await say(id, name);
};
const body = (over: Partial<MailBody> = {}): MailBody => ({
  text: { ru: "Привет, {who}" },
  filter: {},
  ...over,
});
const launch = async (over: Partial<MailBody> = {}) => {
  const m = await saveMail(ctx, null, body(over), "owner");
  await startMail(ctx, m.id, spec);
  return m.id;
};

let stop: (() => Promise<void>) | null = null;
beforeAll(async () => {
  if (REAL) return;
  const db = stubDb();
  builderRpc(db);
  stop = await startPgStub(PORT, db);
});
afterAll(() => stop?.());

beforeEach(async () => {
  setEnvForTests({});
  for (const t of ["conversations", "records", "claims", "seqs", "jobs", "versions"] as const) {
    const { error } = await builderDb(service).from(t).delete().in("bot_id", [A, B]);
    if (error) throw new Error(`${t}: ${error.message}`);
  }
  await publishSpec(service, A, spec, "test");
  sent.length = 0;
  reported.length = 0;
  answer = () => null;
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.telegram.org/")) return real(url, init);
    const p = {
      method: String(url).split("/").at(-1)!,
      ...JSON.parse(String(init!.body)),
    } as Sent;
    if (p.method === "answerCallbackQuery") return new Response('{"ok":true,"result":true}');
    const special = answer(p);
    if (special) return special;
    sent.push(p);
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setEnvForTests(undefined);
});

describe("связи: события сервиса, календарь и канал", () => {
  const push = (o: Record<string, unknown>) =>
    serviceEvent(ctx, JSON.stringify({ event: "delivered", chat_id: "5", ...o }));

  it("событие начинает шаг у клиента один раз, повтор и чужой клиент ничего не шлют", async () => {
    await visit(5, "Аля");
    const before = texts(5).length;
    const both = await Promise.all([
      push({ id: "e1", data: { order: 17 } }),
      push({ id: "e1", data: { order: 17 } }),
    ]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(texts(5).slice(before)).toEqual(["Заказ 17 доставлен"]);
    expect((await push({ chat_id: 99 })).body).toEqual({ ok: false, error: "unknown_client" });
    expect((await push({ event: "nope" })).body.error).toBe("unknown_event");
    expect((await push({ chat_id: "@anna" })).body.error).toBe("bad_field: chat_id");
    expect((await serviceEvent(ctx, "{")).body.error).toBe("bad_json");
    expect(sent.filter((m) => String(m.chat_id) === "99")).toEqual([]);
  });

  it("лента календаря: только действующие записи этого бота", async () => {
    const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    const row = (id: string, status: string, starts_at: string, bot = A) => ({
      bot_id: bot,
      table_key: "bookings",
      data: {
        id,
        status,
        starts_at,
        duration_min: 90,
        service: "Стрижка",
        client: "Аля",
        resource: "main",
      },
    });
    const { error } = await builderDb(service)
      .from("records")
      .insert([
        row("b1", "booked", at(5)),
        row("b2", "cancelled", at(6)),
        row("b3", "booked", at(-24 * 60)),
        row("b4", "booked", at(5), B),
      ]);
    expect(error).toBeNull();
    const events = await bookedEvents(ctx);
    expect(events).toMatchObject([{ id: "b1", minutes: 90, title: "Стрижка, Аля" }]);
  });

  it("запись в канал: кнопка ведёт в бота, второе нажатие не публикует ещё раз", async () => {
    ctx.tenant.settings.telegram = { username: "studio_bot" };
    const m = await saveMail(
      ctx,
      null,
      body({
        text: { ru: "**Скидка** до пятницы" },
        buttons: [{ text: { ru: "Забрать" }, go: "sale" }],
      }),
      "owner",
    );
    const go = () => postToChannel(ctx, api, 1, m, "@studio_news");
    answer = () => refuse(403, "Forbidden: bot is not a member of the channel chat");
    expect(await go()).toEqual({ ok: false, reason: "rights" });
    answer = () => null;
    const both = await Promise.all([go(), go()]);
    expect(both.filter((r) => r.ok)).toEqual([{ ok: true, url: "https://t.me/studio_news/1" }]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      chat_id: "@studio_news",
      text: "Скидка до пятницы",
      reply_markup: {
        inline_keyboard: [[{ text: "Забрать", url: "https://t.me/studio_bot?start=promo" }]],
      },
    });
    const say = (text: string, go = "sale") =>
      channelPost(spec, { text: { ru: text }, buttons: [{ text: { ru: "Да" }, go }] }, "b");
    expect(say("Привет, {user.name}")).toEqual({ ok: false, issue: "vars" });
    expect(say("Привет", "mark")).toEqual({ ok: false, issue: "link" });
  });
});

describe("клиенты", () => {
  it("список, поиск по ответу, метка, источник и карточка", async () => {
    await visit(5, "Аля", "/start insta");
    await visit(6, "Болат");
    await say(7, "/start");
    const all = await listClients(ctx, spec, {});
    expect(all.total).toBe(3);
    // Последний, кто писал, сверху.
    expect(all.clients[0]!.chat).toBe("7");
    const found = async (q: Parameters<typeof listClients>[2]) =>
      (await listClients(ctx, spec, q)).clients.map((c) => c.chat).sort();
    expect(await found({ q: "бол" })).toEqual(["6"]);
    expect(await found({ q: "Клиент 7" })).toEqual(["7"]);
    expect(await found({ tag: "vip" })).toEqual(["5", "6"]);
    expect(await found({ bought: "yes" })).toEqual([]);
    expect(await found({ bought: "no" })).toEqual(["5", "6", "7"]);
    expect(await found({ lang: "kk" })).toEqual([]);
    expect(await found({ seen: { days: 1, than: "less" } })).toEqual(["5", "6", "7"]);
    expect(await found({ seen: { days: 1, than: "more" } })).toEqual([]);
    // Знаки фильтра в поиске ничего не ломают и лишнего не открывают.
    expect(await found({ q: "),bot_id.not.is.null" })).toEqual([]);
    const { rows } = await clientRows(ctx, "5");
    expect(rows.map((r) => [r.table, r.data.name])).toEqual([["requests", "Аля"]]);
    expect(reported).toEqual([]);
  });

  it("отметка из панели не затирает того, что пишет бот", async () => {
    await visit(5, "Аля");
    await Promise.all([
      patchClient(ctx, "5", (v) => ({ ...v, _to: "dana" })),
      say(5, "/sale"),
      patchClient(ctx, "5", (v) => ({ ...v, tags: { ...(v.tags as object), hot: true } })),
    ]);
    const c = (await getClient(ctx, "5"))!;
    expect(c.vars).toMatchObject({ _to: "dana", who: "Аля", tags: { vip: true, hot: true } });
  });

  it("переписка: клиент, бот, кнопка; ответ из панели передаёт клиента человеку", async () => {
    await visit(5, "Аля");
    expect(await builderReply(ctx, api, 1, "5", { text: "Это Дана" }, "dana")).toBe("sent");
    expect(texts(5).at(-1)).toBe("Это Дана");
    await say(5, "Мне нужна помощь");
    const { lines } = await chatLog(ctx, "5");
    expect(lines.map((l) => [l.from, l.text])).toEqual([
      ["client", "/start"],
      ["bot", "Здравствуйте!"],
      ["bot", "Как вас зовут?"],
      ["client", "Аля"],
      ["bot", "Спасибо, Аля"],
      ["seller", "Это Дана"],
      ["client", "Мне нужна помощь"],
    ]);
    expect(lines[5]!.by).toBe("dana");
    expect((await listClients(ctx, spec, { waiting: true })).clients).toHaveLength(1);
  });

  it("ответ из панели тому, кто остановил бота, и тому, кого нет", async () => {
    await visit(5, "Аля");
    answer = () => refuse(403, "Forbidden: bot was blocked by the user");
    expect(await builderReply(ctx, api, 1, "5", { text: "Ау" }, "dana")).toBe("stopped");
    expect((await getClient(ctx, "5"))!.client.gone).toBe(true);
    expect(await builderReply(ctx, api, 1, "404", { text: "Ау" }, "dana")).toBe("no_client");
    expect((await chatLog(ctx, "5")).lines.filter((l) => l.from === "seller")).toEqual([]);
  });

  it("воронка и источники считаются по дошедшим", async () => {
    await visit(5, "Аля", "/start insta");
    await say(6, "/start");
    const seen = await visits(ctx, null);
    const funnel = Object.fromEntries(funnelOf(spec, seen).steps.map((f) => [f.id, f.reached]));
    expect(funnel).toMatchObject({ hello: 2, name: 2, keep: 1, bye: 1 });
    expect(sourcesOf(seen).map((s) => [s.source, s.people])).toEqual(
      expect.arrayContaining([
        ["insta", 1],
        [null, 1],
      ]),
    );
  });

  it("удаление стирает всё о клиенте, деньги остаются без имени, чужие целы", async () => {
    await visit(5, "Аля");
    await visit(6, "Болат");
    const pay = (chat: string) => ({
      bot_id: A,
      table_key: "payments",
      data: { id: `p${chat}`, chat_id: chat, amount: 100, currency: "KZT", name: "Имя" },
    });
    await builderDb(service)
      .from("records")
      .insert([pay("5"), pay("6")]);
    await builderDb(service)
      .from("claims")
      .insert([
        { bot_id: A, key: "payment:p5", owner: "5" },
        { bot_id: A, key: "slot:1", owner: "5" },
        { bot_id: A, key: "slot:2", owner: "6" },
      ]);
    await launch({ quiet: undefined });
    await eraseClient(ctx, spec, "5");
    expect(await getClient(ctx, "5")).toBeNull();
    expect((await clientRows(ctx, "5")).rows).toEqual([]);
    expect((await chatLog(ctx, "5")).lines).toEqual([]);
    const all = await builderDb(service).from("records").select("table_key, data").eq("bot_id", A);
    expect(JSON.stringify(all.data)).not.toContain("Аля");
    const money = all.data!.filter((r) => r.table_key === "payments").map((r) => r.data);
    expect(money).toContainEqual({ id: "p5", amount: 100, currency: "KZT" });
    expect(money).toContainEqual(pay("6").data);
    const claims = await builderDb(service).from("claims").select("key, owner").eq("bot_id", A);
    expect(claims.data).toEqual(
      expect.arrayContaining([
        { key: "payment:p5", owner: "erased" },
        { key: "slot:2", owner: "6" },
      ]),
    );
    expect(claims.data!.some((c) => c.key === "slot:1")).toBe(false);
    expect((await getClient(ctx, "6"))!.client.chat).toBe("6");
    expect((await chatLog(ctx, "6")).lines.length).toBeGreaterThan(0);
  });

  it("клиент из Instagram: вместе с ним стираются его файлы, файлы магазина целы", async () => {
    const removed: string[][] = [];
    (service as unknown as { storage: unknown }).storage = {
      from: (bucket: string) => ({
        remove: async (keys: string[]) => {
          expect(bucket).toBe("product-files");
          removed.push(keys);
          return { data: [], error: null };
        },
      }),
    };
    const chat = "ig_1789";
    const own = `${A}/c11e47${"a".repeat(18)}.jpg`;
    const row = `${A}/c11e47${"b".repeat(18)}.pdf`;
    const shop = `${A}/${"d".repeat(24)}.pdf`;
    const alien = `${B}/c11e47${"e".repeat(18)}.jpg`;
    await logChat(ctx, chat, [
      { from: "client", text: "фото", file: `upload:file/${own}` },
      { from: "bot", text: "прайс", file: `upload:file/${shop}` },
    ]);
    await builderDb(service)
      .from("records")
      .insert([
        {
          bot_id: A,
          table_key: "requests",
          data: { id: "f1", chat_id: chat, doc: `upload:file/${row}`, bad: `upload:file/${alien}` },
        },
      ]);
    await eraseClient(ctx, spec, chat);
    expect(removed.flat().sort()).toEqual([own, row]);
    expect((await chatLog(ctx, chat)).lines).toEqual([]);
  });

  it("старая переписка удаляется, свежая и заявки остаются", async () => {
    await visit(5, "Аля");
    await logChat(ctx, "5", [{ from: "client", text: "давно" }]);
    const later = Date.now() + 91 * 86_400_000;
    await pruneChatLog(Date.now(), [A]);
    expect((await chatLog(ctx, "5")).lines.length).toBeGreaterThan(1);
    await pruneChatLog(later, [B]);
    expect((await chatLog(ctx, "5")).lines.length).toBeGreaterThan(1);
    await pruneChatLog(later, [A]);
    expect((await chatLog(ctx, "5")).lines).toEqual([]);
    expect((await clientRows(ctx, "5")).rows).toHaveLength(1);
  });
});

describe("рассылка", () => {
  it("по метке: дошла один раз каждому, кому нужно, даже когда крон запустился трижды", async () => {
    for (const id of [5, 6, 8, 9, 10, 11, 12]) await visit(id, `Имя${id}`);
    await say(7, "/start");
    await say(6, "/stop");
    sent.length = 0;
    expect(await countAudience(ctx, { tag: "vip" })).toEqual({ all: 7, can: 6 });
    const id = await launch({ filter: { tag: "vip" } });
    await Promise.all([cron(), cron(), cron()]);
    await cron();
    expect(sent.map((m) => [String(m.chat_id), m.text]).sort()).toEqual(
      [5, 8, 9, 10, 11, 12].map((c) => [String(c), `Привет, Имя${c}`]).sort(),
    );
    expect(await getMail(ctx, id)).toMatchObject({
      status: "done",
      total: 6,
      sent: 6,
      blocked: 0,
      failed: 0,
    });
    expect((await chatLog(ctx, "5")).lines.at(-1)).toMatchObject({ from: "mail" });
    expect(reported).toEqual([]);
  });

  it("запустить можно один раз, черновик после запуска не правится", async () => {
    await visit(5, "Аля");
    const m = await saveMail(ctx, null, body(), "owner");
    const both = await Promise.allSettled([1, 2].map(() => startMail(ctx, m.id, spec)));
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(saveMail(ctx, m.id, body(), "owner")).rejects.toThrow();
    await expect(removeMail(ctx, m.id)).rejects.toThrow();
  });

  it("кнопка ведёт в шаг бота, нажавшие считаются людьми, отписка работает", async () => {
    await visit(5, "Аля");
    await visit(6, "Болат");
    const id = await launch({ buttons: [{ text: { ru: "Хочу" }, go: "sale" }] });
    await cron();
    const markup = sent.at(-1)!.reply_markup!;
    const [want, off] = markup.inline_keyboard.flat();
    expect([want!.text, off!.text]).toEqual(["Хочу", "Отписаться от рассылок"]);
    await press(5, want!.callback_data!, markup);
    await press(5, want!.callback_data!, markup);
    expect(texts(5).at(-1)).toBe("Скидка ваша, Аля");
    expect(await mailHits(ctx, [id])).toEqual({ [id]: 1 });
    expect((await chatLog(ctx, "5")).lines.filter((l) => l.text === "Хочу")).toHaveLength(2);
    await press(6, off!.callback_data!, markup);
    sent.length = 0;
    await launch();
    await cron();
    expect(sent.map((m) => String(m.chat_id))).toEqual(["5"]);
  });

  it("честный итог: остановил бота, не принял Telegram, неизвестно; повтора нет", async () => {
    for (const id of [5, 6, 7, 8]) await visit(id, `Имя${id}`);
    sent.length = 0;
    let tries = 0;
    answer = (p) => {
      if (String(p.chat_id) === "6") return refuse(403, "Forbidden: bot was blocked by the user");
      if (String(p.chat_id) === "7") return refuse(400, "Bad Request: chat not found");
      if (String(p.chat_id) === "8") {
        tries++;
        return refuse(502, "Bad Gateway");
      }
      return null;
    };
    const id = await launch();
    await cron();
    await cron();
    expect(await getMail(ctx, id)).toMatchObject({
      status: "done",
      total: 4,
      sent: 1,
      blocked: 1,
      failed: 1,
    });
    expect(tries).toBe(1);
    expect((await countAudience(ctx, {})).can).toBe(3);
  });

  it("остановка: кому не успели, тем не уйдёт", async () => {
    await visit(5, "Аля");
    const id = await launch({ at: "2099-01-01T10:00" });
    await cron();
    expect(texts(5)).not.toContain("Привет, Аля");
    await cancelMail(ctx, id);
    expect(await jobsLeft(ctx, id)).toBe(0);
    await cron();
    expect((await getMail(ctx, id))!.status).toBe("canceled");
    await expect(cancelMail(ctx, id)).rejects.toThrow();
  });

  it("тихие часы: сообщение ждёт утра в очереди", async () => {
    await visit(5, "Аля");
    // Тихо весь день, кроме минуты, которая уже прошла.
    const now = new Date(Date.now() + 5 * 3_600_000);
    const clock = (d: Date) => d.toISOString().slice(11, 16);
    const id = await launch({
      quiet: {
        from: clock(new Date(now.getTime() - 600_000)),
        to: clock(new Date(now.getTime() + 3_600_000)),
      },
    });
    await cron();
    expect(texts(5)).not.toContain("Привет, Аля");
    expect(await jobsLeft(ctx, id)).toBe(1);
    expect((await getMail(ctx, id))!.status).toBe("sending");
  });

  it("проба уходит только администраторам, в итоги и переписку не попадает", async () => {
    await visit(5, "Аля");
    await visit(6, "Болат");
    sent.length = 0;
    const m = await saveMail(ctx, null, body(), "owner");
    const admin = { ...ctx, tenant: { ...ctx.tenant, ownerTelegramId: 5 } } as TenantContext;
    const r = await sendMailTest(admin, api, 1, m);
    expect(r.sent).toBe(1);
    expect(sent.map((x) => String(x.chat_id))).toEqual(["5"]);
    expect(await getMail(ctx, m.id)).toMatchObject({ status: "draft", sent: 0 });
  });

  it("убранный черновик пропадает из списка, служебные таблицы не мешают заявкам", async () => {
    const a = await saveMail(ctx, null, body({ text: { ru: "раз" } }), "owner");
    const b = await saveMail(ctx, null, body({ text: { ru: "два" } }), "owner");
    await saveMail(ctx, b.id, body({ text: { ru: "три" } }), "owner");
    await removeMail(ctx, a.id);
    expect((await listMails(ctx)).mails.map((m) => m.text.ru)).toEqual(["три"]);
    expect(CHAT_LOG.startsWith("_")).toBe(true);
  });
});

describe("деньги", () => {
  const PAY: BotSpec = {
    ...spec,
    commands: {},
    links: {},
    events: [],
    tables: {},
    tags: {},
    payments: { table: "payments", onPaid: "bye" },
    steps: {
      bye: { type: "end", text: { ru: "Спасибо", kk: "Рахмет" } },
      hello: { type: "message", text: { ru: "Привет", kk: "Сәлем" }, next: "bill" },
      bill: {
        type: "block",
        block: "pay.invoice",
        params: {
          product: "club",
          title: { ru: "Клуб", kk: "Клуб" },
          amount: 250,
          currency: "XTR",
          monthly: true,
        },
        next: "bye",
      },
    },
  } as BotSpec;
  const payStars = async (id: number, charge: string, amount = 250) => {
    await say(id, "/start");
    const { data } = await builderDb(service)
      .from("records")
      .select("data")
      .eq("bot_id", A)
      .eq("table_key", "invoices")
      .order("id", { ascending: false })
      .limit(1);
    await send({
      message: {
        message_id: 2,
        chat: { id, type: "private" },
        from: { id, first_name: "Аля", language_code: "ru" },
        successful_payment: {
          currency: "XTR",
          total_amount: amount,
          invoice_payload: `inv:${(data![0]!.data as { id: string }).id}`,
          telegram_payment_charge_id: charge,
        },
      },
    } as never);
  };
  const paid = async () => (await builderRows(ctx, { table: "payments" })).rows;
  beforeEach(async () => {
    // Описание версии держится в памяти сервера: новое описание — новая версия.
    const r = await publishSpec(service, A, PAY, "test");
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true, version: 2 });
    ctx.tenant.settings.builder!.live_version = 2;
    Object.assign(ctx.tenant, { telegramTokenEnc: "enc" });
    ctx.tenant.settings.builder_on = true;
  });
  afterEach(() => {
    ctx.tenant.settings.builder!.live_version = 1;
  });

  it("возврат Звёзд: Telegram, отмена подписки, журнал, отчёт; второй раз не уходит", async () => {
    await payStars(5, "ch1");
    await payStars(6, "ch2");
    const row = (await paid()).find((r) => r.chat === "5")!;
    expect(row.refund).toEqual({ left: 250, was: 0, currency: "XTR", stars: true });
    sent.length = 0;
    const ask = { id: row.id, amount: 250, was: 0 };
    await expect(refundPayment(ctx, { ...ask, amount: 100 }, "admin:o")).rejects.toMatchObject({
      key: "err.builder.refundSum",
    });
    expect(sent).toEqual([]);
    expect(await refundPayment(ctx, ask, "admin:o")).toEqual({ stillRenews: false });
    expect(sent.map((m) => m.method)).toEqual([
      "refundStarPayment",
      "editUserStarSubscription",
      "sendMessage",
    ]);
    expect(sent[0]).toMatchObject({ user_id: 5, telegram_payment_charge_id: "ch1" });
    await expect(refundPayment(ctx, ask, "admin:o")).rejects.toMatchObject({
      key: "err.builder.refundGone",
    });
    const rows = await paid();
    expect(rows).toHaveLength(3);
    expect(rows[0]!.cells).toMatchObject({
      amount: "-250",
      status: "refund",
      confirmed_by: "admin:o",
    });
    expect(rows.filter((r) => r.refund).map((r) => r.chat)).toEqual(["6"]);
    const report = await moneyReport(
      ctx,
      new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 7),
    );
    expect(report.currencies).toMatchObject([
      {
        currency: "XTR",
        came: 500,
        back: 250,
        count: 2,
        products: [{ key: "club" }],
        ways: [{ key: "stars" }],
      },
    ]);
    expect((await moneyReport(ctx, "2020")).currencies).toEqual([]);
  });

  it("Telegram отказал: журнал не тронут; не ответил, а потом «уже возвращено»: записано один раз", async () => {
    await payStars(5, "ch1");
    const ask = { id: (await paid())[0]!.id, amount: 250, was: 0 };
    answer = (p) => (p.method === "refundStarPayment" ? refuse(400, "CHARGE_ID_EMPTY") : null);
    await expect(refundPayment(ctx, ask, "o")).rejects.toMatchObject({
      key: "err.builder.refundRefused",
    });
    answer = (p) => (p.method === "refundStarPayment" ? refuse(502, "bad gateway") : null);
    await expect(refundPayment(ctx, ask, "o")).rejects.toMatchObject({
      key: "err.builder.refundUnknown",
    });
    expect(await paid()).toHaveLength(1);
    // Telegram сам сообщил боту о возврате раньше, чем продавец нажал ещё раз.
    await send({
      message: {
        message_id: 3,
        chat: { id: 5, type: "private" },
        refunded_payment: { currency: "XTR", total_amount: 250, telegram_payment_charge_id: "ch1" },
      },
    } as never);
    expect(await paid()).toHaveLength(2);
    expect((await paid()).some((r) => r.refund)).toBe(false);
  });
});
