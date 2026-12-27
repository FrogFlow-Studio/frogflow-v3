import { randomInt } from "node:crypto";
import { clientFiles } from "@/core/builder/spec/files";
import { CHAT_ID } from "@/core/builder/chat-id";
import { changeable } from "@/core/builder/build/columns";
import { readSheet, type Sheet } from "@/core/builder/build/sheet";
import { builderDb } from "@/core/builder/db";
import { DROPPED } from "@/core/builder/engine/blocks/rows";
import { ASSIGNED } from "@/core/builder/engine/engine";
import type { Row } from "@/core/builder/engine";
import type { BotSpec } from "@/core/builder/spec";
import { refundLeft } from "@/core/builder/money";
import { cellWords, firstStatus, readCell, withCalc } from "@/core/builder/spec/cells";
import { pageAll } from "@/core/db/page";
import { UserError } from "@/core/i18n/user-error";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import { assertBuilderOn } from "./builder.server";
import { moneyTables } from "./builder-money.server";
import { cellOf, describe, specs, type BotColumn } from "./builder-tables.server";

/**
 * Строки, которые записал бот: поиск, отбор, порядок, правка из панели. Всё, что видит клиент
 * (статус, отмена записи), идёт через движок, остальное пишется тихо.
 */

export const ROWS_PAGE = 50;
const CHUNK = 200;

export interface RowQuery {
  table: string;
  q?: string | undefined;
  /** Столбец с вариантами → код варианта; пустой код — ещё не выбран. */
  where?: Record<string, string> | undefined;
  sort?: { column: string; desc: boolean } | undefined;
  offset?: number | undefined;
}

type Stored = { id: number; data: Row; created_at: string };

const fail = (what: string, error: { message: string }) =>
  serverFailure(`Конструктор, ${what}: ${error.message}`);
const gone = () => new UserError("err.builder.noRow", "Этой строки уже нет. Обновите страницу.");
const locked = () =>
  new UserError("err.builder.lockedCell", "Этот столбец ведёт бот, руками его не поменять.");
const badValue = () =>
  new UserError(
    "err.builder.badCell",
    "Такое значение в этот столбец не подходит. Проверьте и попробуйте ещё раз.",
  );

/** Описание таблицы, по которому бот пишет строки: сперва запущенное. */
const home = (all: BotSpec[], key: string): BotSpec | undefined =>
  [...all].reverse().find((s) => s.tables[key]) ?? all.at(-1);

/** Запрос к строкам с поиском и отбором. Порядок и страницу добавляет тот, кто зовёт. */
function search(ctx: TenantContext, columns: BotColumn[], query: RowQuery, count = false) {
  const known = new Map(columns.map((c) => [c.key, c]));
  let q = builderDb(ctx.db)
    .from("records")
    .select("id, data, created_at", count ? { count: "exact" } : undefined)
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", query.table)
    .is(`data->${DROPPED}` as "id", null as never);
  for (const [key, value] of Object.entries(query.where ?? {})) {
    const c = known.get(key);
    if (!c) continue;
    const path = `data->>${key}`;
    if (!value) q = q.or(`${path}.is.null,${path}.eq.`);
    else if (c.type === "tag")
      // Метки лежат через запятую: «a» не должна находить «ab».
      q = q.or(
        [
          `${path}.eq.${value}`,
          `${path}.like."${value},%"`,
          `${path}.like."%, ${value}"`,
          `${path}.like."%, ${value},%"`,
        ].join(","),
      );
    else q = q.eq(path as "id", value as never);
  }
  // Знаки, у которых в фильтре PostgREST свой смысл, в поиске не нужны.
  const word = query.q?.replace(/[,()"\\%*:]/g, " ").trim();
  if (word) {
    const plain = word.toLowerCase();
    const parts = columns.flatMap((c) => {
      const path = `data->>${c.key}`;
      if (c.type === "calc" || c.type === "photo" || c.type === "file") return [];
      // Человек ищет словами, а лежит код варианта.
      if (c.options)
        return c.options
          .filter((o) => Object.values(o.text).some((x) => x?.toLowerCase().includes(plain)))
          .map((o) => `${path}.${c.type === "tag" ? `like.%${o.value}%` : `eq.${o.value}`}`);
      return [`${path}.ilike.%${word}%`];
    });
    q = q.or(parts.length ? parts.join(",") : "id.eq.0");
  }
  return q;
}

/** Клиенты, закреплённые за сотрудником. */
async function chatsOf(ctx: TenantContext, login: string): Promise<string[]> {
  const rows = await pageAll<{ chat_id: string }>(
    (from, to) =>
      builderDb(ctx.db)
        .from("conversations")
        .select("chat_id")
        .eq("bot_id", ctx.tenant.id)
        .eq(`vars->>${ASSIGNED}` as "chat_id", login)
        .order("chat_id")
        .range(from, to),
    "Конструктор, клиенты сотрудника",
  );
  return rows.map((r) => r.chat_id);
}

/** Все строки, которые можно видеть сотруднику: его клиентов и те, что он завёл сам. */
async function ownRows(ctx: TenantContext, columns: BotColumn[], query: RowQuery, login: string) {
  const chats = await chatsOf(ctx, login);
  const parts: Array<[string, string[]]> = [[`data->>${ASSIGNED}`, [login]]];
  for (let i = 0; i < chats.length; i += CHUNK)
    parts.push(["data->>chat_id", chats.slice(i, i + CHUNK)]);
  const seen = new Map<number, Stored>();
  for (const [path, values] of parts)
    for (const r of await pageAll<Stored>(
      (from, to) =>
        search(ctx, columns, query)
          .in(path as "id", values as never)
          .order("id")
          .range(from, to),
      "Конструктор, строки сотрудника",
    ))
      seen.set(r.id, r);
  return [...seen.values()];
}

const byColumn = (column: string, desc: boolean) => (a: Stored, b: Stored) => {
  const [x, y] = [a.data[column] ?? null, b.data[column] ?? null];
  if (x === null || y === null) return x === y ? b.id - a.id : x === null ? 1 : -1;
  const way =
    typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
  return (desc ? -way : way) || b.id - a.id;
};

const sortable = (columns: BotColumn[], sort: RowQuery["sort"]) =>
  sort && columns.some((c) => c.key === sort.column && c.type !== "calc") ? sort : undefined;

/** Где лежит файл клетки: адрес. Файл клиента и номер в Telegram отдаёт только сервер. */
const isAddress = (v: string) => /^(https?|upload):/.test(v) && !clientFiles(v).length;

/** Строка для экрана: только показанные столбцы, служебные поля наружу не идут. */
function shape(all: BotSpec[], table: string, columns: BotColumn[], bookings: boolean) {
  const fields = home(all, table)?.tables[table];
  const money = moneyTables(all);
  return (r: Stored) => {
    const data = withCalc(fields, r.data, true);
    const s = (key: string) => (typeof data[key] === "string" ? (data[key] as string) : null);
    return {
      id: r.id,
      at: r.created_at,
      cells: Object.fromEntries(
        columns.map((c) => {
          const v = cellOf(data, c.key);
          const file = (c.type === "photo" || c.type === "file") && v && !isAddress(v);
          // Номер файла в Telegram остаётся на сервере, экран берёт сам файл по номеру строки.
          return [c.key, file ? "file" : v];
        }),
      ),
      /** Чья строка: из неё открывается карточка клиента. */
      chat: CHAT_ID.test(s("chat_id") ?? "") ? s("chat_id") : null,
      /** Клиент сообщил о переводе, и продавец ещё не ответил. */
      waiting:
        table === "invoices" && data.method === "transfer" && data.status === "reported"
          ? s("id")
          : null,
      /** Платёж, который ещё можно вернуть: сколько осталось и сколько уже вернули. */
      refund:
        money.includes(table) && s("chat_id") && refundLeft(data) > 0
          ? {
              left: refundLeft(data),
              was: Number(data.refunded ?? 0),
              currency: s("currency") ?? "KZT",
              stars: data.provider === "stars",
            }
          : null,
      /** Предстоящая запись: её можно отменить. */
      booking:
        bookings && data.status === "booked" && Date.parse(String(data.starts_at)) > Date.now()
          ? s("id")
          : null,
    };
  };
}

/** Страница строк. mine — логин сотрудника, который видит только своё. */
export async function builderRows(ctx: TenantContext, query: RowQuery, mine: string | null = null) {
  assertBuilderOn(ctx);
  const all = await specs(ctx);
  const { columns, role } = describe(all, query.table);
  const sort = sortable(columns, query.sort);
  const offset = query.offset ?? 0;
  let rows: Stored[];
  let total: number;
  if (mine) {
    const own = await ownRows(ctx, columns, query, mine);
    own.sort(sort ? byColumn(sort.column, sort.desc) : (a, b) => b.id - a.id);
    total = own.length;
    rows = own.slice(offset, offset + ROWS_PAGE);
  } else {
    let q = search(ctx, columns, query, true);
    if (sort)
      q = q.order(`data->${sort.column}` as "id", { ascending: !sort.desc, nullsFirst: false });
    const { data, error, count } = await q
      .order("id", { ascending: false })
      .range(offset, offset + ROWS_PAGE - 1);
    if (error) throw fail("строки", error);
    rows = data as Stored[];
    total = count ?? 0;
  }
  return {
    rows: rows.map(shape(all, query.table, columns, role === "booking")),
    total,
    more: offset + rows.length < total,
  };
}

/** Все строки по тому же отбору: для Excel. */
export async function allRows(
  ctx: TenantContext,
  query: RowQuery,
  mine: string | null,
): Promise<Stored[]> {
  const all = await specs(ctx);
  const { columns } = describe(all, query.table);
  const fields = home(all, query.table)?.tables[query.table];
  const rows = mine
    ? (await ownRows(ctx, columns, query, mine)).sort((a, b) => a.id - b.id)
    : await pageAll<Stored>(
        (from, to) => search(ctx, columns, query).order("id").range(from, to),
        "Конструктор, выгрузка",
      );
  return rows.map((r) => ({ ...r, data: withCalc(fields, r.data, true) }));
}

/**
 * Розыгрыш: случайная строка из отобранных. У клиента один шанс, сколько бы строк он ни оставил,
 * а выбранные раньше (skip) и их другие строки уже не участвуют.
 */
export async function drawRow(
  ctx: TenantContext,
  query: RowQuery,
  skip: number[] = [],
  mine: string | null = null,
) {
  assertBuilderOn(ctx);
  const all = await specs(ctx);
  const { columns, people } = describe(all, query.table);
  if (!people) throw locked();
  const rows = await allRows(ctx, query, mine);
  const who = (r: Stored) => (typeof r.data.chat_id === "string" ? r.data.chat_id : `row:${r.id}`);
  const out = new Set(rows.filter((r) => skip.includes(r.id)).map(who));
  const pool = new Map<string, Stored>();
  for (const r of rows) if (!out.has(who(r)) && !pool.has(who(r))) pool.set(who(r), r);
  const list = [...pool.values()];
  const row = list.length ? list[randomInt(list.length)]! : null;
  return { of: list.length, row: row && shape(all, query.table, columns, false)(row) };
}

async function readRow(ctx: TenantContext, table: string, id: number): Promise<Stored> {
  const { data, error } = await builderDb(ctx.db)
    .from("records")
    .select("id, data, created_at")
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", table)
    .eq("id", id)
    .is(`data->${DROPPED}` as "id", null as never)
    .maybeSingle();
  if (error) throw fail("строка", error);
  if (!data) throw gone();
  return data as Stored;
}

/** Своя ли это строка у сотрудника, которому видно только своё. */
async function assertRowMine(ctx: TenantContext, row: Row, mine: string | null) {
  if (!mine || row[ASSIGNED] === mine) return;
  if (typeof row.chat_id === "string") return assertClientMine(ctx, row.chat_id, mine);
  throw gone();
}

export async function assertClientMine(ctx: TenantContext, chat: string, mine: string | null) {
  if (!mine) return;
  const { data, error } = await builderDb(ctx.db)
    .from("conversations")
    .select("chat_id")
    .eq("bot_id", ctx.tenant.id)
    .eq("chat_id", chat)
    .eq(`vars->>${ASSIGNED}` as "chat_id", mine)
    .maybeSingle();
  if (error) throw fail("клиент сотрудника", error);
  if (!data)
    throw new UserError(
      "err.builder.notYours",
      "Этот клиент закреплён не за вами. Попросите администратора передать его вам.",
    );
}

/** Строка по номеру записи бота (счёт, запись): своя ли она у сотрудника. */
export async function assertRefMine(
  ctx: TenantContext,
  table: string | null,
  ref: string,
  mine: string | null,
) {
  if (!mine) return;
  let q = builderDb(ctx.db)
    .from("records")
    .select("data")
    .eq("bot_id", ctx.tenant.id)
    .eq("data->>id" as "id", ref as never);
  if (table) q = q.eq("table_key", table);
  const { data, error } = await q.order("id").limit(20);
  if (error) throw fail("строка сотрудника", error);
  if (!data.length) throw gone();
  for (const r of data) await assertRowMine(ctx, r.data as Row, mine);
}

/**
 * Запись из панели тем же вызовом, что у бота: строки меняются целиком или никак, а чужие
 * столбцы не затираются. Очередь правок держит служебный разговор `test:panel`: клиентом он не
 * считается. build зовётся заново, если кто-то успел раньше.
 */
async function panelCommit(
  ctx: TenantContext,
  build: () => Promise<{
    rows?: Array<{ table: string; row: Row }>;
    updates?: Array<{ table: string; id: string; set: Row }>;
  } | null>,
): Promise<boolean> {
  const db = builderDb(ctx.db);
  for (let i = 0; i < 6; i++) {
    const { data, error } = await db
      .from("conversations")
      .select("rev")
      .eq("bot_id", ctx.tenant.id)
      .eq("chat_id", "test:panel")
      .maybeSingle();
    if (error) throw fail("правка строки", error);
    const change = await build();
    if (!change) return false;
    const rev = data?.rev ?? null;
    const done = await db.rpc("commit_event", {
      p_chat: "test:panel",
      p_expected: rev as number,
      p_conv: { lang: "ru", waiting: null, mode: "bot", vars: {}, rev: (rev ?? 0) + 1 } as never,
      p_rows: (change.rows ?? []) as never,
      p_updates: (change.updates ?? []) as never,
      p_jobs: [] as never,
    });
    if (done.error) throw fail("правка строки", done.error);
    if (done.data === true) return true;
  }
  throw new UserError("err.builder.busyRows", "Таблицу правят сразу несколько человек. Повторите.");
}

/** Номер строки: старым строкам, которые записали без него, даём при первой правке. */
async function refOfRow(ctx: TenantContext, table: string, r: Stored): Promise<string> {
  if (typeof r.data.id === "string" && r.data.id) return r.data.id;
  const id = `r${r.id}`;
  const { error } = await builderDb(ctx.db)
    .from("records")
    .update({ data: { ...r.data, id } })
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", table)
    .eq("id", r.id)
    .is("data->>id" as "id", null as never);
  if (error) throw fail("номер строки", error);
  const now = await readRow(ctx, table, r.id);
  return String(now.data.id);
}

export type EditResult = "saved" | "same" | "sent";

/** Поменять клетки одной строки. О новом статусе клиенту пишет бот, если у статуса есть слова. */
export async function editRow(
  ctx: TenantContext,
  table: string,
  id: number,
  raw: Record<string, string>,
  mine: string | null,
): Promise<EditResult> {
  assertBuilderOn(ctx);
  const all = await specs(ctx);
  const { columns, role } = describe(all, table);
  const row = await readRow(ctx, table, id);
  await assertRowMine(ctx, row.data, mine);
  const set: Row = {};
  let status: { key: string; say: boolean } | null = null;
  for (const [key, text] of Object.entries(raw)) {
    const c = columns.find((x) => x.key === key);
    if (!c?.edit) throw locked();
    const v = readCell(c, text);
    if (v === undefined) throw badValue();
    if ((row.data[key] ?? null) === v) continue;
    // Номер файла из Telegram экран не знает и прислать обратно не может.
    if (text === "file" && (c.type === "photo" || c.type === "file")) continue;
    set[key] = v;
    if (c.type === "status")
      status = { key, say: Boolean(c.options?.find((o) => o.value === v)?.say) };
  }
  if (!Object.keys(set).length) return "same";
  if (role === "order" && set.status === "paid")
    throw new UserError(
      "err.builder.paidByHand",
      "«Оплачен» ставит бот, когда деньги подтверждены. Нажмите «Деньги пришли» у счёта.",
    );
  if ((role === "order" || role === "booking") && status && row.data.status === "cancelled")
    throw new UserError(
      "err.builder.cancelledRow",
      "Отменённое не вернуть: товар и время уже свободны для других. Оформите заново.",
    );
  const ref = await refOfRow(ctx, table, row);
  const chat = typeof row.data.chat_id === "string" ? row.data.chat_id : null;
  if (status && chat && (status.say || role !== "own")) {
    const { status: s, changed } = await viaEngine(ctx, chat, table, ref, set);
    if (s === "conflict")
      throw new UserError(
        "err.builder.busyClient",
        "Клиент сейчас пишет боту. Повторите через пару секунд.",
      );
    if (!changed) return "same";
    return status.say || (role === "booking" && set[status.key] === "cancelled") ? "sent" : "saved";
  }
  await panelCommit(ctx, async () => ({ updates: [{ table, id: ref, set }] }));
  return "saved";
}

async function viaEngine(ctx: TenantContext, chatId: string, table: string, id: string, set: Row) {
  const version = ctx.tenant.settings.builder?.live_version;
  if (!version || !ctx.tenant.telegramTokenEnc)
    throw new UserError(
      "err.builder.notLive",
      "Бот сейчас не запущен, ответ клиенту не уйдёт. Запустите бота и нажмите ещё раз.",
    );
  const { api } = await import("./customer-notify.server");
  const { builderRowSet } = await import("@/channels/telegram/builder/handle.server");
  return builderRowSet(ctx, api(ctx), version, { chatId, table, id, set });
}

/** Может ли владелец сам заводить и убирать строки: деньги, записи и заказы ведёт только бот. */
const assertOwn = (all: BotSpec[], table: string) => {
  if (!all.some((s) => changeable(s).includes(table))) throw locked();
};

/** Завести строку руками: клиент позвонил или пришёл сам. key один на форму, повтор не задвоит. */
export async function addBotRow(
  ctx: TenantContext,
  table: string,
  key: string,
  raw: Record<string, string>,
  by: string,
): Promise<boolean> {
  return insertRows(ctx, table, key, by, (columns) => {
    const row: Row = {};
    for (const [k, text] of Object.entries(raw)) {
      const c = columns.find((x) => x.key === k);
      if (!c?.edit) throw locked();
      const v = readCell(c, text);
      if (v === undefined) throw badValue();
      row[k] = v;
    }
    return Object.values(row).some((v) => v !== null) ? [row] : [];
  });
}

/** Строки из файла: проверяем заново, строки с ошибками пропускаем. */
export async function importRows(
  ctx: TenantContext,
  table: string,
  key: string,
  csv: string,
  by: string,
): Promise<{ added: number; skipped: number }> {
  let sheet: Sheet | null = null;
  const done = await insertRows(ctx, table, key, by, (columns) => {
    sheet = readSheet(
      columns.filter((c) => c.edit),
      csv,
    );
    return sheet.rows;
  });
  const read = sheet as Sheet | null;
  return {
    added: done ? (read?.rows.length ?? 0) : 0,
    skipped: new Set(read?.problems.map((p) => p.line)).size,
  };
}

async function insertRows(
  ctx: TenantContext,
  table: string,
  key: string,
  by: string,
  make: (columns: BotColumn[]) => Row[],
): Promise<boolean> {
  assertBuilderOn(ctx);
  const all = await specs(ctx);
  assertOwn(all, table);
  const fields = home(all, table)?.tables[table];
  const first = firstStatus(fields);
  const rows = make(describe(all, table).columns).map((row, i) => ({
    table,
    row: {
      ...row,
      ...Object.fromEntries(Object.entries(first).filter(([k]) => !row[k])),
      id: `${key}_${i}`,
      // Кто завёл: сотрудник, который видит только своё, свою строку не потеряет.
      [ASSIGNED]: by,
    },
  }));
  if (!rows.length) return false;
  return panelCommit(ctx, async () => {
    const { data, error } = await builderDb(ctx.db)
      .from("records")
      .select("id")
      .eq("bot_id", ctx.tenant.id)
      .eq("table_key", table)
      .eq("data->>id" as "id", `${key}_0` as never)
      .limit(1);
    if (error) throw fail("новая строка", error);
    return data.length ? null : { rows };
  });
}

/** Убрать строку. В базе остаётся отметка, в таблице, у клиента и в Excel строки больше нет. */
export async function dropBotRow(
  ctx: TenantContext,
  table: string,
  id: number,
  mine: string | null,
): Promise<void> {
  assertBuilderOn(ctx);
  assertOwn(await specs(ctx), table);
  const row = await readRow(ctx, table, id);
  await assertRowMine(ctx, row.data, mine);
  const ref = await refOfRow(ctx, table, row);
  await panelCommit(ctx, async () => ({ updates: [{ table, id: ref, set: { [DROPPED]: true } }] }));
}

/** Строки связанной таблицы для выбора: владелец видит первый столбец. */
export async function refChoices(
  ctx: TenantContext,
  table: string,
  q: string,
  mine: string | null,
): Promise<string[]> {
  assertBuilderOn(ctx);
  const all = await specs(ctx);
  const spec = home(all, table);
  const t = spec?.tables[table];
  const [first] = Object.entries(t?.fields ?? {});
  if (!t || !first) return [];
  const words = (row: Row) =>
    String(cellWords(first[1], row[first[0]], spec!.bot.defaultLanguage) ?? "").trim();
  const near = (x: string) => x && x.toLowerCase().includes(q.trim().toLowerCase());
  if (t.rows) return [...new Set(t.rows.map(words).filter(near))].slice(0, 20);
  const { rows } = await builderRows(ctx, { table, q }, mine);
  return [...new Set(rows.map((r) => words(r.cells)).filter(Boolean))].slice(0, 20);
}

/** Файл клетки: номер в Telegram, если клиент прислал его боту. */
export async function rowFile(
  ctx: TenantContext,
  id: number,
  field: string,
  mine: string | null,
): Promise<string | null> {
  assertBuilderOn(ctx);
  const { data, error } = await builderDb(ctx.db)
    .from("records")
    .select("data, table_key")
    .eq("bot_id", ctx.tenant.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw fail("файл строки", error);
  if (!data) return null;
  const c = describe(await specs(ctx), data.table_key).columns.find((x) => x.key === field);
  const v = (data.data as Row)[field];
  if ((c?.type !== "photo" && c?.type !== "file") || typeof v !== "string") return null;
  await assertRowMine(ctx, data.data as Row, mine);
  return isAddress(v) ? null : v;
}
