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

const orderId = z.string().uuid();
const clickKey = z.string().min(8).max(64);
const amountMinor = z.number().int().positive().max(1e13);

/** Отменить неоплаченный заказ v4 с причиной (менеджер и выше, как в v3). */
export const v4CancelOrderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ orderId, reason: z.string().min(1).max(500) }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { cancelV4Order } = await import("./v4-orders.server");
    return cancelV4Order(ctx, { ...data, by });
  });

/** Принять оплату вручную (наличные, перевод мимо бота) — запись в книге v4. */
export const v4PayOrderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({ orderId, amountMinor, key: clickKey, note: z.string().max(500).optional() })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { payV4Order } = await import("./v4-orders.server");
    return payV4Order(ctx, { ...data, by });
  });

/** Возврат по заказу v4: запись в книге и, по выбору, товар на склад. Деньги продавец возвращает сам. */
export const v4RefundOrderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        orderId,
        amountMinor,
        reason: z.string().min(1).max(500),
        key: clickKey,
        restock: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { refundV4Order } = await import("./v4-orders.server");
    return refundV4Order(ctx, { ...data, by });
  });
