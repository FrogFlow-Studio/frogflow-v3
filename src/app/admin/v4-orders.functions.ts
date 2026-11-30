import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ORDER_FILTERS } from "@/v4/core/platform";

/**
 * «Заказы (v4)»: все заказы магазина в схеме v4 постранично. Только чтение;
 * кнопки строки (шаг, трек-номер) — функции «Сегодня (v4)» с ролью менеджера.
 * Открыто бухгалтеру (requireAdminFinance): ему — без имени покупателя.
 */
export const v4OrdersFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({
        filter: z.enum(ORDER_FILTERS),
        no: z.number().int().positive().nullable(),
        older: z.number().int().min(1).max(720).nullable().default(null),
        after: z
          .object({ at: z.string().datetime({ offset: true }), id: z.string().uuid() })
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { ctx, accountant } = await (
      await import("@/app/auth/guards.server")
    ).requireAdminFinance({ v4: true });
    const { loadV4Orders, redactV4Orders } = await import("./v4-orders.server");
    const view = await loadV4Orders(ctx, data);
    return accountant ? redactV4Orders(view) : view;
  });
