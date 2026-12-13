import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** «Обращения (v4)» (127): модуль helpdesk; просмотр — любая роль, правка — от менеджера. */
const statusSchema = z.enum(["open", "waiting", "closed"]);

export const v4TicketsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({ status: statusSchema.nullable(), page: z.number().int().min(0).max(10_000) })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("helpdesk", undefined, { v4: true });
    const { loadV4Tickets } = await import("./v4-tickets.server");
    return loadV4Tickets(ctx, data);
  });

export const v4TicketHistoryFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ ticketId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("helpdesk", undefined, { v4: true });
    const { ticketHistory } = await import("@/v4/core/tickets");
    const { v4DbOf } = await import("@/v4/core/db");
    return ticketHistory(v4DbOf(ctx), ctx.tenant.id, data.ticketId);
  });

export const v4UpdateTicketFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        ticketId: z.string().uuid(),
        rev: z.number().int().min(0),
        status: statusSchema,
        assignee: z.string().max(80).nullable(),
        note: z.string().max(1000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("helpdesk", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { updateTicket } = await import("@/v4/core/tickets");
    const { v4DbOf } = await import("@/v4/core/db");
    return updateTicket(v4DbOf(ctx), { botId: ctx.tenant.id, ...data, by });
  });

export const v4SetTicketOverdueFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        hours: z
          .number()
          .int()
          .refine((h) => [0, 1, 2, 4, 8, 24].includes(h)),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("helpdesk", "manager", { v4: true });
    const { setOverdueHours } = await import("@/v4/core/tickets");
    const { v4DbOf } = await import("@/v4/core/db");
    return setOverdueHours(v4DbOf(ctx), ctx.tenant.id, data.hours);
  });
