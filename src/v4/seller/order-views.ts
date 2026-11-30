import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import { ORDER_FILTERS, type OrderFilter } from "../core/platform";

/**
 * Заказы (060): сохранённые виды (имя, фильтр, «старше N часов») и массовое
 * «напомнить об оплате». Вид с тем же именем заменяется; до 20 на магазин.
 * Напоминание — одно на заказ навсегда (pay_reminders), шлёт крон уведомлений.
 */
export type OrderView = {
  id: string;
  name: string;
  filter: OrderFilter;
  olderHours: number | null;
};
export const VIEW_NAME_MAX = 40;
export const OLDER_HOURS_MAX = 720;

const isFilter = (v: unknown): v is OrderFilter =>
  (ORDER_FILTERS as readonly unknown[]).includes(v);

export async function listOrderViews(db: V4Db, botId: string): Promise<OrderView[]> {
  const rows = await db.call("list_order_views", { p_bot_id: botId });
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    filter: isFilter(r.filter) ? r.filter : "all",
    olderHours: r.older_hours == null ? null : Number(r.older_hours),
  }));
}

export function validOlderHours(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= OLDER_HOURS_MAX;
}

export async function saveOrderView(
  db: V4Db,
  input: {
    botId: string;
    name: string;
    filter: OrderFilter;
    olderHours: number | null;
    by: string;
  },
): Promise<{ ok: true; id: string } | { ok: false; code: "bad_input" | "full" }> {
  const name = input.name.trim();
  if (
    !name ||
    name.length > VIEW_NAME_MAX ||
    !isFilter(input.filter) ||
    (input.olderHours !== null && !validOlderHours(input.olderHours))
  )
    return { ok: false, code: "bad_input" };
  const r = (
    await db.call("save_order_view", {
      p_bot_id: input.botId,
      p_name: name,
      p_filter: input.filter,
      p_older_hours: input.olderHours,
      p_by: input.by,
    })
  )[0]?.save_order_view;
  if (typeof r !== "string") throw serverFailure("v4.save_order_view: пустой ответ");
  return r === "full" ? { ok: false, code: "full" } : { ok: true, id: r };
}

export async function deleteOrderView(db: V4Db, botId: string, id: string): Promise<boolean> {
  const r = (await db.call("delete_order_view", { p_bot_id: botId, p_id: id }))[0]
    ?.delete_order_view;
  if (typeof r !== "boolean") throw serverFailure("v4.delete_order_view: пустой ответ");
  return r;
}

export type RemindResult = { queued: number; already: number };

/** Напомнить об оплате всем открытым заказам с долгом старше N часов (1..720). */
export async function remindUnpaid(
  db: V4Db,
  input: { botId: string; olderHours: number; by: string },
): Promise<{ ok: true; data: RemindResult } | { ok: false; code: "bad_input" }> {
  if (!validOlderHours(input.olderHours) || !input.by.trim())
    return { ok: false, code: "bad_input" };
  const raw = (
    await db.call("remind_unpaid", {
      p_bot_id: input.botId,
      p_older_hours: input.olderHours,
      p_by: input.by,
    })
  )[0]?.remind_unpaid as { queued?: unknown; already?: unknown } | null | undefined;
  if (!raw) throw serverFailure("v4.remind_unpaid: пустой ответ");
  return { ok: true, data: { queued: Number(raw.queued ?? 0), already: Number(raw.already ?? 0) } };
}
