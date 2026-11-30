import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ORDER_FILTERS } from "@/v4/core/platform";

/**
 * «Заказы (v4)» (060): сохранённые виды — смотреть вся команда, сохранять и удалять
 * менеджер и выше; «напомнить об оплате» всем неоплаченным старше N часов — менеджер.
 */
export const v4OrderViewsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { loadV4OrderViews } = await import("./v4-order-views.server");
  return loadV4OrderViews(ctx);
});

export const v4SaveOrderViewFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        name: z.string().trim().min(1).max(40),
        filter: z.enum(ORDER_FILTERS),
        olderHours: z.number().int().min(1).max(720).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { saveV4OrderView } = await import("./v4-order-views.server");
    return saveV4OrderView(ctx, { ...data, by });
  });

export const v4DeleteOrderViewFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { deleteV4OrderView } = await import("./v4-order-views.server");
    return deleteV4OrderView(ctx, data.id);
  });

export const v4RemindUnpaidFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ olderHours: z.number().int().min(1).max(720) }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { remindV4Unpaid } = await import("./v4-order-views.server");
    return remindV4Unpaid(ctx, { ...data, by });
  });
