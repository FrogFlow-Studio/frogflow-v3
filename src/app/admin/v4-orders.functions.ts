import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ORDER_FILTERS } from "@/v4/core/platform";

/**
 * «Заказы (v4)»: все заказы магазина в схеме v4 постранично. Только чтение;
 * кнопки строки (шаг, трек-номер) — функции «Сегодня (v4)» с ролью менеджера.
 */
export const v4OrdersFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({
        filter: z.enum(ORDER_FILTERS),
        no: z.number().int().positive().nullable(),
        after: z
          .object({ at: z.string().datetime({ offset: true }), id: z.string().uuid() })
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4Orders } = await import("./v4-orders.server");
    return loadV4Orders(ctx, data);
  });
