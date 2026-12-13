import { serviceDb } from "@/core/db/client.server";
import { tenantDirectory } from "@/core/tenant/resolve.server";
import { postgrestV4Db, type V4Db } from "@/v4/core/db";
import { readValueReport } from "@/v4/core/depth";
import { shopPreflight } from "@/v4/core/platform";
import {
  loadOperatorDesk,
  moneyBoard,
  operatorPress,
  caseTitleRu,
  splitQueueCases,
  type OperatorDesk,
  type QueueCase,
} from "@/v4/screens/operator-desk";
import { attention, type AttentionScreen } from "@/v4/screens/screens";

/**
 * «Внимание (v4)» оператора: дела оператора по всем магазинам схемы v4 и
 * светофор магазинов (v4.attention, только сервисная роль). Схема v4 не
 * открыта в PostgREST (PGRST106) — «не подключена», а не сбой; любая
 * другая ошибка — сбой. Имена магазинов — из справочника арендаторов.
 */

export type ShopCheck = {
  blockers: string[];
  warnings: string[];
  spentMicroUsd: number;
  ordersPaid: number;
};

export type V4AttentionView =
  | { state: "not_connected" }
  | {
      state: "ready";
      screen: AttentionScreen;
      names: Record<string, string>;
      checks: Record<string, ShopCheck>;
      desk: OperatorDesk;
    };

const SCHEMA_NOT_EXPOSED = /schema must be one of|PGRST106/i;

export async function loadV4Attention(
  db: V4Db = postgrestV4Db(serviceDb()),
  names: () => Promise<Array<{ id: string; name: string }>> = tenantDirectory,
): Promise<V4AttentionView> {
  let screen: AttentionScreen;
  try {
    screen = await attention(db);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return { state: "not_connected" };
    throw e;
  }
  const ids = new Set([...screen.shops.map((s) => s.botId), ...screen.cases.map((c) => c.botId)]);
  const byId: Record<string, string> = {};
  if (ids.size) for (const t of await names()) if (ids.has(t.id)) byId[t.id] = t.name;
  const to = new Date();
  const from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  const checks: Record<string, ShopCheck> = {};
  for (const shop of screen.shops) {
    const report = await shopPreflight(db, shop.botId);
    const value = await readValueReport(db, { botId: shop.botId, from, to });
    checks[shop.botId] = {
      blockers: report.blockers,
      warnings: report.warnings,
      spentMicroUsd: value.spentMicroUsd,
      ordersPaid: value.ordersPaid,
    };
  }
  return { state: "ready", screen, names: byId, checks, desk: await loadOperatorDesk(db) };
}

/** Только светофор и имена (утренняя сводка): без предполётных проверок по магазинам. */
export async function loadV4AttentionLite(
  db: V4Db = postgrestV4Db(serviceDb()),
  names: () => Promise<Array<{ id: string; name: string }>> = tenantDirectory,
): Promise<
  | { state: "not_connected" }
  | { state: "ready"; screen: AttentionScreen; names: Record<string, string> }
> {
  let screen: AttentionScreen;
  try {
    screen = await attention(db);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return { state: "not_connected" };
    throw e;
  }
  const ids = new Set(screen.shops.map((s) => s.botId));
  const byId: Record<string, string> = {};
  if (ids.size) for (const t of await names()) if (ids.has(t.id)) byId[t.id] = t.name;
  return { state: "ready", screen, names: byId };
}

const QUEUE_QUIET = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

/**
 * Два списка открытых дел: магазин, вид, заголовок и ссылка на карточку.
 * Имена — из справочника, если его передали. Лиды и заявки на модуль отдельно.
 */
export async function loadV4Queue(
  db: V4Db = postgrestV4Db(serviceDb()),
  names: () => Promise<Array<{ id: string; name: string }>> = async () => [],
): Promise<
  { state: "not_connected" } | { state: "ready"; leads: QueueCase[]; stuck: QueueCase[] }
> {
  try {
    const rows = await db.call("open_cases", {});
    const ids = new Set(rows.map((r) => String(r.bot_id ?? "")));
    const byId: Record<string, string> = {};
    if (ids.size) for (const t of await names()) if (ids.has(t.id)) byId[t.id] = t.name;
    const items: QueueCase[] = rows.map((r) => {
      const botId = String(r.bot_id ?? "");
      const kind = String(r.kind ?? "");
      return {
        id: String(r.id ?? ""),
        botId,
        shop: byId[botId] ?? botId.slice(0, 8),
        kind,
        title: caseTitleRu(kind),
      };
    });
    const split = splitQueueCases(items);
    return { state: "ready", leads: split.leads, stuck: split.stuck };
  } catch (e) {
    if (e instanceof Error && QUEUE_QUIET.test(e.message)) return { state: "not_connected" };
    throw e;
  }
}

/** Книга платформы и выручка магазина. Оплату не пишет. */
export async function loadV4Money(
  db: V4Db = postgrestV4Db(serviceDb()),
): Promise<{ state: "not_connected" } | { state: "ready"; billing: string; sales: string }> {
  try {
    const desk = await loadOperatorDesk(db);
    const board = moneyBoard({
      books: desk.books,
      confirmedInvoices: desk.confirmedInvoices,
      unpaidInvoices: desk.unpaidInvoices,
    });
    return { state: "ready", billing: board.billing, sales: board.sales };
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return { state: "not_connected" };
    throw e;
  }
}

/** Закрыть дело. «Оплачено» не пишется. */
export async function closeV4Attention(
  input: { botId: string; caseId: string; by: string },
  db: V4Db = postgrestV4Db(serviceDb()),
): Promise<{ ok: boolean }> {
  const closed = await operatorPress(db, {
    action: "close",
    botId: input.botId,
    caseId: input.caseId,
    by: input.by,
  });
  return { ok: closed.ok };
}
