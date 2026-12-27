import { filledByBot } from "@/core/builder/build/edit";
import { readDraft } from "@/core/builder/build/draft.server";
import { builderDb } from "@/core/builder/db";
import { changeable, tableRole, usualStatuses } from "@/core/builder/build/columns";
import type { Row } from "@/core/builder/engine";
import { DROPPED } from "@/core/builder/engine/blocks/rows";
import { loadSpec } from "@/core/builder/live.server";
import type { BotSpec, Field, LocalText } from "@/core/builder/spec";
import { shopDateTime, toCsv } from "@/core/export/csv";
import { UserError } from "@/core/i18n/user-error";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import { assertBuilderOn } from "./builder.server";
import type { RowQuery } from "./builder-rows.server";

/**
 * Таблицы «Своего бота» в админке: что записал бот. Строки, которые ведёт сам владелец (услуги,
 * события), лежат в описании и правятся вместе со схемой, сюда они не входят.
 */

/** Столбцы таблиц, которые заводят готовые блоки. Остальные поля служебные. */
const SYSTEM: Record<string, string[]> = {
  bookings: ["date", "time", "service", "client", "status"],
  orders: ["number", "items", "total", "currency", "delivery_name", "address", "client", "status"],
  invoices: ["id", "title", "amount", "currency", "code", "rest", "status"],
  tickets: ["number", "event", "holder", "status", "used_at"],
  gifts: ["code", "amount", "left", "currency", "until", "status"],
  invites: ["referrer", "invitee_name", "at"],
  payments: [
    "amount",
    "currency",
    "product",
    "provider",
    "invoice_id",
    "refunded",
    "status",
    "confirmed_by",
    "note",
  ],
};

/** Столбцы блоков, в которых деньги: показываем как суммы, фильтруем как числа. */
const SUMS = new Set(["amount", "rest", "total", "refunded", "left"]);

export interface BotColumn extends Pick<Field, "type" | "options" | "ref"> {
  key: string;
  /** Название из описания; null — столбец блока, его подписывает экран. */
  label: LocalText | null;
  /** Можно ли поменять клетку руками. */
  edit: boolean;
}

export interface BotTable {
  key: string;
  label: LocalText | null;
  columns: BotColumn[];
  /** Кто ведёт строки: записи, заказы и деньги бот заводит только сам. */
  role: "booking" | "order" | "money" | "own";
  /** Можно ли завести, загрузить и убрать строку руками. */
  own: boolean;
  /** Строки оставляют клиенты: среди них можно провести розыгрыш. */
  people: boolean;
  count: number;
}

/** Описания, по которым бот пишет данные: работающее и черновик. */
export async function specs(ctx: TenantContext): Promise<BotSpec[]> {
  const version = ctx.tenant.settings.builder?.live_version;
  const [saved, live] = await Promise.all([
    readDraft(ctx),
    version ? loadSpec(ctx, version) : Promise.resolve(null),
  ]);
  const draft = saved.draft?.built?.spec;
  return [...(draft ? [draft] : []), ...(live ? [live] : [])];
}

/** Столбцы, по которым бот узнаёт запись, заказ или строку: их руками не меняют. */
const KEPT = new Set(["id", "key", "date", "time", "starts_at", "number", "total", "items"]);

export function describe(all: BotSpec[], key: string): Omit<BotTable, "count"> {
  const spec = all.find((s) => s.tables[key]);
  const own = spec?.tables[key];
  const roles = all.map((s) => tableRole(s, key));
  const role = roles.find((r) => r !== "own") ?? "own";
  // Таблица платежей может называться иначе, столбцы у неё те же.
  const system = all.some((s) => s.payments?.table === key) ? SYSTEM.payments! : SYSTEM[key];
  const plain = (k: string): BotColumn => ({
    key: k,
    label: null,
    type: SUMS.has(k) ? "money" : "text",
    edit: false,
  });
  // Бот со старым описанием: столбца в нём нет, а статус у записей и заказов есть всегда.
  const status = (): BotColumn =>
    all.length && (role === "booking" || role === "order")
      ? { ...plain("status"), type: "status", options: usualStatuses(all[0]!, role), edit: true }
      : plain("status");
  const add = (k: string) => (k === "status" ? status() : plain(k));
  const columns = own
    ? [
        ...Object.entries(own.fields).map(([k, f]) => ({
          key: k,
          label: f.label,
          type: f.type,
          ...(f.options ? { options: f.options } : {}),
          ...(f.ref ? { ref: f.ref } : {}),
          edit: role !== "money" && f.type !== "calc" && (role === "own" || !KEPT.has(k)),
        })),
        // Кто записан и не отменил ли: это бот пишет всегда, даже если столбца в описании нет.
        ...(role === "booking" ? ["client", "status"] : role === "order" ? (system ?? []) : [])
          .filter((k) => !own.fields[k])
          .map(add),
      ]
    : (system ?? []).map(add);
  return {
    key,
    label: own?.label ?? null,
    columns,
    role,
    own: role === "own" && all.some((s) => changeable(s).includes(key)),
    people:
      role === "own" &&
      all.some((s) => Object.values(s.steps).some((x) => x.type === "save" && x.table === key)),
  };
}

export async function builderTables(
  ctx: TenantContext,
  mine: string | null = null,
): Promise<{ tables: BotTable[]; people: number }> {
  assertBuilderOn(ctx);
  const all = await specs(ctx);
  const keys = [...new Set(all.flatMap((s) => [...filledByBot(s)]))];
  const db = builderDb(ctx.db);
  const [tables, people] = await Promise.all([
    Promise.all(
      keys.map(async (key) => {
        if (mine) {
          const { builderRows } = await import("./builder-rows.server");
          return {
            ...describe(all, key),
            count: (await builderRows(ctx, { table: key }, mine)).total,
          };
        }
        const { count, error } = await db
          .from("records")
          .select("id", { count: "exact", head: true })
          .eq("bot_id", ctx.tenant.id)
          .eq("table_key", key)
          .is(`data->${DROPPED}` as "id", null as never);
        if (error) throw serverFailure(`Конструктор, таблицы: ${error.message}`);
        return { ...describe(all, key), count: count ?? 0 };
      }),
    ),
    // Сколько людей писали боту: разговор заводится на первое сообщение.
    db
      .from("conversations")
      .select("chat_id", { count: "exact", head: true })
      .eq("bot_id", ctx.tenant.id)
      // Проба черновика клиентом не считается.
      .not("chat_id", "like", "test:%")
      .then(({ count, error }) => {
        if (error) throw serverFailure(`Конструктор, гости: ${error.message}`);
        return count ?? 0;
      }),
  ]);
  return { tables, people };
}

export const cellOf = (row: Row, key: string) => {
  const v = row[key];
  return v === undefined || v === null || typeof v === "object" ? "" : String(v);
};

/** Вся таблица для Excel по тому же отбору, что на экране. title и word подписывает экран. */
export async function builderCsv(
  ctx: TenantContext,
  query: RowQuery,
  title: (column: string, label: LocalText | null) => string,
  word: (column: BotColumn, value: string) => string = (_c, v) => v,
  mine: string | null = null,
): Promise<{ csv: string; count: number }> {
  assertBuilderOn(ctx);
  const { columns } = describe(await specs(ctx), query.table);
  const { allRows } = await import("./builder-rows.server");
  const rows = await allRows(ctx, query, mine);
  const head = [title("at", null), ...columns.map((c) => title(c.key, c.label))];
  return {
    csv: toCsv(
      head,
      rows.map((r) => [
        shopDateTime(r.created_at, ctx.timezone),
        ...columns.map((c) => word(c, cellOf(r.data, c.key))),
      ]),
    ),
    count: rows.length,
  };
}

/** Ответ продавца о переводе. Возвращает фразу движка: что вышло. */
export const confirmTransfer = (
  ctx: TenantContext,
  invoice: string,
  came: boolean,
  actor: string,
) => sellerAction(ctx, `own:${came ? "paid" : "no"}:${invoice}`, actor);

/** Отмена записи продавцом: клиент получает сообщение, время снова свободно. */
export const cancelBookingRow = (ctx: TenantContext, booking: string, actor: string) =>
  sellerAction(ctx, `own:cancel:${booking}`, actor);

/** То же действие, что кнопкой в Telegram. */
async function sellerAction(
  ctx: TenantContext,
  data: string,
  actor: string,
): Promise<string | null> {
  assertBuilderOn(ctx);
  const version = ctx.tenant.settings.builder?.live_version;
  if (!version || !ctx.tenant.telegramTokenEnc)
    throw new UserError(
      "err.builder.notLive",
      "Бот сейчас не запущен, ответ клиенту не уйдёт. Запустите бота и нажмите ещё раз.",
    );
  const { api } = await import("./customer-notify.server");
  const { builderOwnerAction } = await import("@/channels/telegram/builder/handle.server");
  return builderOwnerAction(ctx, api(ctx), version, data, actor);
}
