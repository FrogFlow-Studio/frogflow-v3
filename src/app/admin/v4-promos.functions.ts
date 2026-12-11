import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { UserError } from "@/core/i18n/user-error";

/** Правка кодов: роль не ниже менеджера (v4-roles.test) и модуль coupons в тарифе. */
function couponsOn(ctx: { tenant: { modules: { coupons?: boolean } } }) {
  if (!ctx.tenant.modules.coupons)
    throw new UserError("err.auth.moduleOff", "Модуль «{module}» не подключён к вашему тарифу.", {
      module: "coupons",
    });
}

/** «Промокоды (v4)»: модуль coupons; просмотр — любая роль продавца, правка — от менеджера. */
export const v4PromosFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("coupons", undefined, { v4: true });
  const { loadV4Promos } = await import("./v4-promos.server");
  return loadV4Promos(ctx);
});

export const v4CreatePromoFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        code: z.string().trim().min(3).max(32),
        kind: z.enum(["percent", "fixed"]),
        value: z.number().positive().max(100_000_000),
        maxUses: z.number().int().positive().max(1_000_000).nullable(),
        oncePerBuyer: z.boolean(),
        expiresAt: z.string().datetime({ offset: true }).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("coupons", "manager", { v4: true });
    couponsOn(ctx);
    const by = await guards.adminActor({ v4: true });
    const { createV4Promo } = await import("./v4-promos.server");
    return createV4Promo(ctx, { ...data, by });
  });

export const v4TogglePromoFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ id: z.number().int().positive(), active: z.boolean() }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("coupons", "manager", { v4: true });
    couponsOn(ctx);
    const { toggleV4Promo } = await import("./v4-promos.server");
    return toggleV4Promo(ctx, data);
  });
