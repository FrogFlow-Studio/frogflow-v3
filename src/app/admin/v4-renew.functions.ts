import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { RENEW_MAX_DAYS, RENEW_MIN_DAYS } from "@/v4/core/renewals";

/**
 * Товар-подписка (123), модуль subscriptions: срок смотрит вся команда, меняет
 * менеджер и выше. null — товар не подписка.
 */
export const v4RenewDaysFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("subscriptions", undefined, { v4: true });
    const { productRenewDays } = await import("@/v4/core/renewals");
    const { v4DbOf } = await import("@/v4/core/db");
    return { days: await productRenewDays(v4DbOf(ctx), ctx.tenant.id, data.productId) };
  });

export const v4SetRenewDaysFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        days: z.number().int().min(RENEW_MIN_DAYS).max(RENEW_MAX_DAYS).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("subscriptions", "manager", { v4: true });
    const { setRenewDays } = await import("@/v4/core/renewals");
    const { v4DbOf } = await import("@/v4/core/db");
    return setRenewDays(v4DbOf(ctx), { botId: ctx.tenant.id, ...data });
  });
