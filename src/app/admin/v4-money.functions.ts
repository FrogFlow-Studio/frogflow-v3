import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * «Сверка дня (v4)»: пришло / по заказам / разница за день по поясу магазина.
 * Только чтение; открыто бухгалтеру (requireAdminFinance): имён покупателей тут нет.
 */
export const v4DayCheckFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({
        day: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { ctx } = await (
      await import("@/app/auth/guards.server")
    ).requireAdminFinance({ v4: true });
    const { sellsNow } = await import("@/core/tenant/sells.server");
    const { loadV4Money } = await import("./v4-money.server");
    const sells = await sellsNow(ctx).catch(() => true);
    return loadV4Money(ctx, data.day, undefined, { sells });
  });
