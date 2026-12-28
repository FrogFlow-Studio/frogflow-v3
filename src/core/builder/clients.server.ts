import type { TenantContext } from "@/core/tenant/resolve.server";
import { serviceDb } from "@/core/db/client.server";
import { eachPage, pageAll } from "@/core/db/page";
import { serverFailure } from "@/lib/server-failure";
import {
  clientOfRow,
  VISIT_COLUMNS,
  type BotClient,
  type ClientFilter,
  type Visit,
} from "./clients";
import { channelOf, CHAT_ID } from "./chat-id";
import { clientFiles } from "./spec/files";
import { builderDb } from "./db";
import type { Row, Vars } from "./engine";
import { DROPPED } from "./engine/blocks/rows";
import { GONE, OFF, PAID, SEEN, SINCE, SOURCE } from "./engine/engine";
import type { BotSpec, Lang } from "./spec";

/**
 * Клиенты «Своего бота»: список, карточка, переписка и удаление данных. Разговоры проверочной
 * ссылки (test:…) клиентами не считаются.
 */

/** Переписка с клиентами: служебная таблица, в «Данных» её не видно. */
export const CHAT_LOG = "_chat";
/** Рассылки: одна строка на рассылку. */
export const MAILS = "_mail";
/** Сколько дней хранится переписка. */
export const CHAT_LOG_DAYS = 90;

export const CLIENTS_PAGE = 50;
const LOG_PAGE = 50;
const ROWS_PAGE = 50;
const DAY = 86_400_000;

const fail = (what: string, error: { message: string }) =>
  serverFailure(`Конструктор, ${what}: ${error.message}`);

type Ctx = Pick<TenantContext, "db" | "tenant">;

/** Запросы строятся по-разному, а отбор один: берём из построителя только нужное. */
interface Filterable {
  eq(column: string, value: string): this;
  is(column: string, value: null): this;
  not(column: string, op: string, value: string | null): this;
  gte(column: string, value: string): this;
  lt(column: string, value: string): this;
}

/** Условия отбора на запросе к разговорам. */
export function applyFilter<Q>(query: Q, f: ClientFilter, now = Date.now()): Q {
  let q = query as unknown as Filterable;
  q = q.not("chat_id", "like", "test:%");
  if (f.tag) q = q.eq(`vars->tags->>${f.tag}`, "true");
  if (f.bought === "yes") q = q.not(`vars->${PAID}->>n`, "is", null);
  if (f.bought === "no") q = q.is(`vars->${PAID}->>n`, null);
  if (f.lang) q = q.eq("lang", f.lang);
  if (f.seen) {
    const edge = new Date(now - f.seen.days * DAY).toISOString();
    q = f.seen.than === "less" ? q.gte(`vars->>${SEEN}`, edge) : q.lt(`vars->>${SEEN}`, edge);
  }
  if (f.source === "") q = q.is(`vars->>${SOURCE}`, null);
  else if (f.source) q = q.eq(`vars->>${SOURCE}`, f.source);
  return q as unknown as Q;
}

/**
 * Кому можно писать первым: не отписался, не остановил бота. Instagram и WhatsApp дают ответить
 * только в течение 24 часов, поэтому рассылка идёт одним клиентам из Telegram.
 */
export function reachable<Q>(query: Q): Q {
  return (query as unknown as Filterable)
    .is(`vars->>${OFF}`, null)
    .is(`vars->>${GONE}`, null)
    .not("chat_id", "like", "ig_%")
    .not("chat_id", "like", "wa_%") as unknown as Q;
}

const conversations = (ctx: Ctx) => builderDb(ctx.db).from("conversations");

type Found = { chat_id: string; lang: string; mode: "bot" | "operator"; vars: Vars };
const toClient = (r: Found): BotClient =>
  clientOfRow({ chat: r.chat_id, lang: r.lang as Lang, mode: r.mode, vars: r.vars });

export interface ClientQuery extends ClientFilter {
  /** Имя, номер чата или ответ на вопрос. */
  q?: string | undefined;
  /** Ждут ответа человека. */
  waiting?: boolean | undefined;
  /** Закреплённые за сотрудником. */
  to?: string | undefined;
}

/** Ответы клиента, по которым есть смысл искать: их он написал словами. */
function searchable(spec: BotSpec | null): string[] {
  const names = Object.values(spec?.steps ?? {}).flatMap((s) =>
    s.type === "ask" && ["text", "phone", "email", "iin", "number"].includes(s.input)
      ? [s.saveAs]
      : [],
  );
  return [...new Set(names)].slice(0, 12);
}

export async function listClients(
  ctx: Ctx,
  spec: BotSpec | null,
  query: ClientQuery,
  offset = 0,
): Promise<{ clients: BotClient[]; total: number; more: boolean }> {
  let q = applyFilter(
    conversations(ctx).select("chat_id, lang, mode, vars", { count: "exact" }),
    query,
  ).eq("bot_id", ctx.tenant.id);
  if (query.waiting) q = q.eq("mode", "operator");
  if (query.to) q = q.eq("vars->>_to", query.to);
  // Знаки, у которых в фильтре PostgREST свой смысл, в поиске не нужны.
  const word = query.q?.replace(/[,()"\\%*:]/g, " ").trim();
  if (word)
    q = q.or(
      ["vars->user->>name", "chat_id", ...searchable(spec).map((n) => `vars->>${n}`)]
        .map((c) => `${c}.ilike.%${word}%`)
        .join(","),
    );
  const { data, error, count } = await q
    .order(`vars->>${SEEN}`, { ascending: false, nullsFirst: false })
    .order("chat_id")
    .range(offset, offset + CLIENTS_PAGE - 1);
  if (error) throw fail("клиенты", error);
  const total = count ?? 0;
  return {
    clients: (data as Found[]).map(toClient),
    total,
    more: offset + data.length < total,
  };
}

export async function getClient(
  ctx: Ctx,
  chat: string,
): Promise<{ client: BotClient; vars: Vars; rev: number } | null> {
  if (!CHAT_ID.test(chat)) return null;
  const { data, error } = await conversations(ctx)
    .select("chat_id, lang, mode, vars, rev")
    .eq("bot_id", ctx.tenant.id)
    .eq("chat_id", chat)
    .maybeSingle();
  if (error) throw fail("клиент", error);
  return data && { client: toClient(data as Found), vars: data.vars, rev: data.rev };
}

/**
 * Поправить отметки клиента: метки, ответственного, отписку. Условие на rev: бот пишет в тот же
 * разговор, чужое не затираем. false — клиента нет.
 */
export async function patchClient(
  ctx: Ctx,
  chat: string,
  change: (vars: Vars) => Vars,
): Promise<boolean> {
  for (let i = 0; i < 5; i++) {
    const now = await getClient(ctx, chat);
    if (!now) return false;
    const { data, error } = await conversations(ctx)
      .update({ vars: change(now.vars), rev: now.rev + 1 })
      .eq("bot_id", ctx.tenant.id)
      .eq("chat_id", chat)
      .eq("rev", now.rev)
      .select("chat_id");
    if (error) throw fail("отметки клиента", error);
    if (data.length) return true;
  }
  throw serverFailure("Конструктор: разговор клиента всё время занят");
}

/** Клиент остановил бота: в рассылки он больше не попадает, пока не напишет сам. */
export const markGone = (ctx: Ctx, chat: string) =>
  patchClient(ctx, chat, (vars) => ({ ...vars, [GONE]: true }));

/** Что бот записал об этом клиенте: заявки, записи, заказы, счета, от новых к старым. */
export async function clientRows(
  ctx: Ctx,
  chat: string,
): Promise<{ rows: Array<{ id: number; table: string; at: string; data: Row }>; more: boolean }> {
  const { data, error } = await builderDb(ctx.db)
    .from("records")
    .select("id, table_key, data, created_at")
    .eq("bot_id", ctx.tenant.id)
    .eq("data->>chat_id", chat)
    .is(`data->${DROPPED}` as "id", null as never)
    .order("id", { ascending: false })
    .limit(ROWS_PAGE + 1);
  if (error) throw fail("строки клиента", error);
  return {
    rows: data
      .slice(0, ROWS_PAGE)
      .map((r) => ({ id: r.id, table: r.table_key, at: r.created_at, data: r.data })),
    more: data.length > ROWS_PAGE,
  };
}

/* ── переписка ──────────────────────────────────────────────────────── */

export interface ChatLine {
  from: "client" | "bot" | "seller" | "mail";
  text: string;
  /** Подписи кнопок под сообщением бота. */
  buttons?: string;
  /** Файл клиента: вид и номер в Telegram. */
  kind?: string;
  file?: string;
  /** Кто ответил из админки. */
  by?: string;
}

/** Записать реплики. Переписка — удобство: её сбой не должен остановить ответ клиенту. */
export async function logChat(ctx: Ctx, chat: string, lines: ChatLine[]): Promise<void> {
  const kept = lines.filter((l) => l.text || l.file || l.buttons);
  if (!kept.length) return;
  const { error } = await builderDb(ctx.db)
    .from("records")
    .insert(
      kept.map((l) => ({
        bot_id: ctx.tenant.id,
        table_key: CHAT_LOG,
        data: { id: chat, ...l, text: l.text.slice(0, 4096) } as Row,
      })),
    );
  if (error) throw fail("переписка", error);
}

export async function chatLog(
  ctx: Ctx,
  chat: string,
  before?: number,
): Promise<{ lines: Array<ChatLine & { id: number; at: string }>; more: boolean }> {
  let q = builderDb(ctx.db)
    .from("records")
    .select("id, data, created_at")
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", CHAT_LOG)
    .eq("ref", chat)
    .order("id", { ascending: false })
    .limit(LOG_PAGE + 1);
  if (before) q = q.lt("id", before);
  const { data, error } = await q;
  if (error) throw fail("переписка", error);
  return {
    lines: data
      .slice(0, LOG_PAGE)
      .reverse()
      .map((r) => {
        const { id: _, ...line } = r.data as unknown as ChatLine & { id: string };
        return { ...line, id: r.id, at: r.created_at };
      }),
    more: data.length > LOG_PAGE,
  };
}

/** Номер файла клиента из переписки: отдаём только то, что он прислал этому боту. */
export async function chatFile(
  ctx: Ctx,
  line: number,
): Promise<{ file: string; chat: string } | null> {
  const { data, error } = await builderDb(ctx.db)
    .from("records")
    .select("data")
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", CHAT_LOG)
    .eq("id", line)
    .maybeSingle();
  if (error) throw fail("файл клиента", error);
  const { file, chat_id } = data?.data ?? {};
  return typeof file === "string" ? { file, chat: String(chat_id ?? "") } : null;
}

/* ── отчёты ─────────────────────────────────────────────────────────── */

/** Все, кто пришёл не раньше since (ISO); null — за всё время. */
export async function visits(ctx: Ctx, since: string | null): Promise<Visit[]> {
  return pageAll<Visit>((from, to) => {
    let q = applyFilter(conversations(ctx).select(VISIT_COLUMNS), {}).eq("bot_id", ctx.tenant.id);
    if (since) q = q.gte(`vars->>${SINCE}`, since);
    return q.order("chat_id").range(from, to) as unknown as PromiseLike<{
      data: Visit[] | null;
      error: { message: string } | null;
    }>;
  }, "Конструктор, воронка");
}

/** Сколько клиентов подходит под отбор и скольким из них можно написать. */
export async function countAudience(
  ctx: Ctx,
  f: ClientFilter,
): Promise<{ all: number; can: number }> {
  const head = () =>
    applyFilter(conversations(ctx).select("chat_id", { count: "exact", head: true }), f).eq(
      "bot_id",
      ctx.tenant.id,
    );
  const [all, can] = await Promise.all([head(), reachable(head())]);
  if (all.error) throw fail("получатели", all.error);
  if (can.error) throw fail("получатели", can.error);
  return { all: all.count ?? 0, can: can.count ?? 0 };
}

/* ── удаление по просьбе клиента ────────────────────────────────────── */

/** Что остаётся от строк с деньгами: суммы и номера, без человека. */
const MONEY_KEPT = new Set([
  "id",
  "number",
  "title",
  "amount",
  "currency",
  "status",
  "method",
  "provider",
  "product",
  "invoice_id",
  "at",
]);

/**
 * Стереть всё, что бот знает о клиенте: ответы, переписку, заявки, записи, билеты, очередь
 * сообщений. Платежи и счета остаются без имени и номера: это учёт денег. Удалять строки ключ
 * магазина не может, поэтому здесь служебный ключ и везде условие на магазин.
 */
export async function eraseClient(ctx: Ctx, spec: BotSpec | null, chat: string): Promise<void> {
  if (!CHAT_ID.test(chat)) return;
  const db = builderDb(serviceDb());
  const bot = ctx.tenant.id;
  const check = async (what: string, q: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await q;
    if (error) throw fail(`удаление: ${what}`, error);
  };
  const money = ["invoices", spec?.payments?.table ?? "payments"];
  // Файлы из Instagram и WhatsApp лежат у нас: собираем их, пока на них есть ссылки.
  const files = new Set<string>();
  const collect = (own: "ref" | "data->>chat_id") =>
    eachPage<{ id: number; data: Row }>(
      (from, to) => {
        const rows = db.from("records").select("id, data").eq("bot_id", bot).eq(own, chat);
        return (own === "ref" ? rows.eq("table_key", CHAT_LOG) : rows).order("id").range(from, to);
      },
      "Конструктор, удаление: файлы",
      async (rows) => {
        for (const f of clientFiles(rows)) if (f.startsWith(`${bot}/`)) files.add(f);
      },
      200,
    );
  if (channelOf(chat) !== "telegram") {
    await collect("ref");
    await collect("data->>chat_id");
    const keys = [...files];
    for (let i = 0; i < keys.length; i += 100)
      await check(
        "файлы",
        serviceDb()
          .storage.from("product-files")
          .remove(keys.slice(i, i + 100)),
      );
  }
  await check("очередь", db.from("jobs").delete().eq("bot_id", bot).eq("chat_id", chat));
  await eachPage<{ id: number; data: Row }>(
    // Каждая страница снова первая: прошлые строки уже без номера чата.
    () =>
      db
        .from("records")
        .select("id, data")
        .eq("bot_id", bot)
        .in("table_key", money)
        .eq("data->>chat_id", chat)
        .order("id")
        .range(0, 199),
    "Конструктор, удаление: деньги",
    async (rows) => {
      for (const r of rows)
        await check(
          "деньги",
          db
            .from("records")
            .update({
              data: Object.fromEntries(Object.entries(r.data).filter(([k]) => MONEY_KEPT.has(k))),
            })
            .eq("bot_id", bot)
            .eq("id", r.id),
        );
    },
    200,
  );
  await check("строки", db.from("records").delete().eq("bot_id", bot).eq("data->>chat_id", chat));
  await check(
    "переписка",
    db.from("records").delete().eq("bot_id", bot).eq("table_key", CHAT_LOG).eq("ref", chat),
  );
  for (const side of ["referrer", "invitee"])
    await check(
      "приглашения",
      db
        .from("records")
        .delete()
        .eq("bot_id", bot)
        .eq("table_key", "invites")
        .eq(`data->>${side}`, chat),
    );
  // Отметки об оплате не дают провести один платёж дважды: их обезличиваем, а не удаляем.
  // Экранируем спецсимволы LIKE (\, %, _): у ig_*/wa_* ID всегда есть «_».
  const escLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");
  const chatLike = escLike(chat);
  for (const key of ["payment:%", "invoice:%"]) {
    await check(
      "отметки оплаты",
      db
        .from("claims")
        .update({ owner: "erased" })
        .eq("bot_id", bot)
        .like("key", key)
        .eq("owner", chat),
    );
    for (const own of [`${chatLike}:%`, `${chatLike}|%`])
      await check(
        "отметки оплаты",
        db
          .from("claims")
          .update({ owner: "erased" })
          .eq("bot_id", bot)
          .like("key", key)
          .like("owner", own),
      );
  }
  await check("отметки", db.from("claims").delete().eq("bot_id", bot).eq("owner", chat));
  for (const own of [`${chatLike}:%`, `${chatLike}|%`])
    await check("отметки", db.from("claims").delete().eq("bot_id", bot).like("owner", own));
  await check("отметки", db.from("claims").delete().eq("bot_id", bot).like("key", `%:${chatLike}`));
  // Разговор последним: сорвалось раньше — клиент ещё в списке, и удаление можно повторить.
  await check("разговор", db.from("conversations").delete().eq("bot_id", bot).eq("chat_id", chat));
}

/** Удалить переписку старше CHAT_LOG_DAYS у всех магазинов (раз в день, крон retention). */
export async function pruneChatLog(now = Date.now(), scope?: readonly string[]) {
  if (scope && !scope.length) return { deleted: 0, done: true };
  const db = builderDb(serviceDb());
  let q = db
    .from("records")
    .select("id")
    .eq("table_key", CHAT_LOG)
    .lt("created_at", new Date(now - CHAT_LOG_DAYS * DAY).toISOString());
  if (scope) q = q.in("bot_id", [...scope]);
  const { data, error } = await q.order("id").limit(1000);
  if (error) throw fail("чистка переписки", error);
  const ids = data.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { error: e } = await db
      .from("records")
      .delete()
      .in("id", ids.slice(i, i + 200));
    if (e) throw fail("чистка переписки", e);
  }
  return { deleted: ids.length, done: ids.length < 1000 };
}
