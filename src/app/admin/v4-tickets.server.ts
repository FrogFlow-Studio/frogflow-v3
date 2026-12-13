import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, type V4Db } from "@/v4/core/db";
import { listTickets, overdueHours, type TicketRow, type TicketStatus } from "@/v4/core/tickets";
import { shopReady } from "@/v4/screens/actions";

/**
 * «Обращения (v4)» (127, модуль helpdesk): список по статусу страницей, срок
 * напоминания о вопросе без ответа. Отвечают покупателю в «Разговорах».
 */
export type V4TicketsView =
  | { state: "no_shop" }
  | {
      state: "ready";
      status: TicketStatus | null;
      page: number;
      rows: TicketRow[];
      more: boolean;
      overdueHours: number;
    };

export async function loadV4Tickets(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { status: TicketStatus | null; page: number },
  db: V4Db = v4DbOf(ctx),
): Promise<V4TicketsView> {
  if (!(await shopReady(db, ctx.tenant.id))) return { state: "no_shop" };
  const list = await listTickets(db, ctx.tenant.id, input);
  return {
    state: "ready",
    ...input,
    ...list,
    overdueHours: await overdueHours(db, ctx.tenant.id),
  };
}
