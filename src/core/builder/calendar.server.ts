import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import { builderDb } from "./db";
import type { CalendarEvent } from "./ics";
import { loadSpec } from "./live.server";
import type { BotSpec } from "./spec";

const PAGE = 500;
const DAY = 86_400_000;
/** Прошлые записи нужны недолго: свериться, кто был. */
const PAST_DAYS = 30;

/** Таблицы, куда бот пишет записи на время. */
export const bookingTables = (spec: BotSpec): string[] => [
  ...new Set(
    Object.values(spec.steps).flatMap((s) =>
      s.type === "block" && s.block === "booking.slots"
        ? [typeof s.params?.table === "string" ? s.params.table : "bookings"]
        : [],
    ),
  ),
];

/** Действующие записи за месяц назад и все будущие. */
export async function bookedEvents(ctx: TenantContext, now = new Date()): Promise<CalendarEvent[]> {
  const version = ctx.tenant.settings.builder?.live_version;
  if (!version) return [];
  const tables = bookingTables(await loadSpec(ctx, version));
  if (!tables.length) return [];
  const since = new Date(now.getTime() - PAST_DAYS * DAY).toISOString();
  const out: CalendarEvent[] = [];
  for (let last = 0; ;) {
    const { data, error } = await builderDb(ctx.db)
      .from("records")
      .select("id, data")
      .eq("bot_id", ctx.tenant.id)
      .in("table_key", tables)
      .eq("data->>status" as "table_key", "booked")
      .gte("data->>starts_at" as "table_key", since)
      .gt("id", last)
      .order("id")
      .limit(PAGE);
    if (error) throw serverFailure(`Конструктор, календарь: ${error.message}`);
    for (const r of data) {
      const d = r.data as Record<string, unknown>;
      const at = String(d.starts_at ?? "");
      if (Number.isNaN(Date.parse(at))) continue;
      const who = d.resource && d.resource !== "main" ? String(d.resource) : "";
      out.push({
        id: String(d.id ?? r.id),
        at,
        minutes: Number(d.duration_min) || 60,
        title: [d.service, d.client, who].filter(Boolean).map(String).join(", ") || "—",
      });
    }
    if (data.length < PAGE) return out;
    last = data.at(-1)!.id;
  }
}
