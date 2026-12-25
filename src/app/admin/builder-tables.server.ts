import { filledByBot } from "@/core/builder/build/edit";
import { readDraft } from "@/core/builder/build/draft.server";
import { builderDb } from "@/core/builder/db";
import { INVOICES, type Row } from "@/core/builder/engine";
import { loadSpec } from "@/core/builder/live.server";
import type { BotSpec, LocalText } from "@/core/builder/spec";
import { pageAll } from "@/core/db/page";
import { shopDateTime, toCsv } from "@/core/export/csv";
import { UserError } from "@/core/i18n/user-error";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import { assertBuilderOn } from "./builder.server";

/**
 * Таблицы «Своего бота» в админке: что записал бот. Строки, которые ведёт сам владелец (услуги,
 * события), лежат в описании и правятся вместе со схемой, сюда они не входят.
 */

/** Столбцы таблиц, которые заводят готовые блоки. Остальные поля служебные. */
const SYSTEM: Record<string, string[]> = {
  bookings: ["date", "time", "service", "resource", "duration_min"],
  orders: ["number", "items", "total", "currency"],
  invoices: ["id", "title", "amount", "currency", "status"],
  tickets: ["number", "event", "holder", "status", "used_at"],
  invites: ["referrer", "invitee_name", "at"],
  payments: ["amount", "currency", "product", "provider", "invoice_id", "status", "confirmed_by"],
};
const PAGE = 50;

export interface BotTable {
  key: string;
  /** Название из описания; null — таблица блока, её подписывает экран. */
  label: LocalText | null;
  columns: Array<{ key: string; label: LocalText | null }>;
  count: number;
}

/** Описания, по которым бот пишет данные: работающее и черновик. */
async function specs(ctx: TenantContext): Promise<BotSpec[]> {
  const version = ctx.tenant.settings.builder?.live_version;
  const [saved, live] = await Promise.all([
    readDraft(ctx),
    version ? loadSpec(ctx, version) : Promise.resolve(null),
  ]);
  const draft = saved.draft?.built?.spec;
  return [...(draft ? [draft] : []), ...(live ? [live] : [])];
}

function describe(all: BotSpec[], key: string): Omit<BotTable, "count"> {
  const own = all.map((s) => s.tables[key]).find(Boolean);
  // Таблица платежей может называться иначе, столбцы у неё те же.
  const system = all.some((s) => s.payments?.table === key) ? SYSTEM.payments! : SYSTEM[key];
  const columns = own
    ? Object.entries(own.fields).map(([k, f]) => ({ key: k, label: f.label }))
    : (system ?? []).map((k) => ({ key: k, label: null }));
  return { key, label: own?.label ?? null, columns };
}

export async function builderTables(
  ctx: TenantContext,
): Promise<{ tables: BotTable[]; people: number }> {
  assertBuilderOn(ctx);
  const all = await specs(ctx);
  const keys = [...new Set(all.flatMap((s) => [...filledByBot(s)]))];
  const db = builderDb(ctx.db);
  const [tables, people] = await Promise.all([
    Promise.all(
      keys.map(async (key) => {
        const { count, error } = await db
          .from("records")
          .select("id", { count: "exact", head: true })
          .eq("bot_id", ctx.tenant.id)
          .eq("table_key", key);
        if (error) throw serverFailure(`Конструктор, таблицы: ${error.message}`);
        return { ...describe(all, key), count: count ?? 0 };
      }),
    ),
    // Сколько людей писали боту: разговор заводится на первое сообщение.
    db
      .from("conversations")
      .select("chat_id", { count: "exact", head: true })
      .eq("bot_id", ctx.tenant.id)
      .then(({ count, error }) => {
        if (error) throw serverFailure(`Конструктор, гости: ${error.message}`);
        return count ?? 0;
      }),
  ]);
  return { tables, people };
}

const cellOf = (row: Row, key: string) => {
  const v = row[key];
  return v === undefined || v === null || typeof v === "object" ? "" : String(v);
};

/** Страница строк: только показанные столбцы, служебные поля наружу не идут. */
export async function builderRows(ctx: TenantContext, key: string, before?: number) {
  assertBuilderOn(ctx);
  const { columns } = describe(await specs(ctx), key);
  let q = builderDb(ctx.db)
    .from("records")
    .select("id, data, created_at")
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", key)
    .order("id", { ascending: false })
    .limit(PAGE + 1);
  if (before) q = q.lt("id", before);
  const { data, error } = await q;
  if (error) throw serverFailure(`Конструктор, строки: ${error.message}`);
  return {
    rows: data.slice(0, PAGE).map((r) => ({
      id: r.id,
      at: r.created_at,
      cells: Object.fromEntries(columns.map((c) => [c.key, cellOf(r.data, c.key)])),
      /** Клиент сообщил о переводе, и продавец ещё не ответил. */
      waiting:
        key === INVOICES && r.data.method === "transfer" && r.data.status === "reported"
          ? String(r.data.id)
          : null,
    })),
    more: data.length > PAGE,
  };
}

/** Вся таблица для Excel. title подписывает столбцы, у которых нет названия в описании. */
export async function builderCsv(
  ctx: TenantContext,
  key: string,
  title: (column: string, label: LocalText | null) => string,
): Promise<{ csv: string; count: number }> {
  assertBuilderOn(ctx);
  const { columns } = describe(await specs(ctx), key);
  const db = builderDb(ctx.db);
  const rows = await pageAll<{ id: number; data: Row; created_at: string }>(
    (from, to) =>
      db
        .from("records")
        .select("id, data, created_at")
        .eq("bot_id", ctx.tenant.id)
        .eq("table_key", key)
        .order("id")
        .range(from, to),
    "Конструктор, выгрузка",
  );
  const head = [title("at", null), ...columns.map((c) => title(c.key, c.label))];
  return {
    csv: toCsv(
      head,
      rows.map((r) => [
        shopDateTime(r.created_at, ctx.timezone),
        ...columns.map((c) => cellOf(r.data, c.key)),
      ]),
    ),
    count: rows.length,
  };
}

/** Ответ продавца о переводе. Возвращает фразу движка: что вышло. */
export async function confirmTransfer(
  ctx: TenantContext,
  invoice: string,
  came: boolean,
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
  return builderOwnerAction(
    ctx,
    api(ctx),
    version,
    `own:${came ? "paid" : "no"}:${invoice}`,
    actor,
  );
}
