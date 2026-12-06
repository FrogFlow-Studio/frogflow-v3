import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * «Розыгрыши (v4)»: модуль giveaways; просмотр — любая роль продавца, правка,
 * выбор и замена победителя — от менеджера (v4-roles.test).
 */
export const v4GiveawaysFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("giveaways", undefined, { v4: true });
  const { loadV4Giveaways } = await import("./v4-giveaways.server");
  return loadV4Giveaways(ctx);
});

export const v4SaveGiveawayFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid().nullable(),
        rev: z.number().int().positive().nullable(),
        title: z.string().trim().min(1).max(120),
        prize: z.string().trim().min(1).max(300),
        conditions: z.string().trim().max(1000),
        endsAt: z.string().datetime({ offset: true }),
        winners: z.number().int().min(1).max(50),
        requirePaid: z.boolean(),
        excludeBlocked: z.boolean(),
        excludeStaff: z.boolean(),
        prizePromoPercent: z.number().int().min(0).max(100),
        promoDays: z.number().int().min(1).max(365),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("giveaways", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { saveV4Giveaway } = await import("./v4-giveaways.server");
    return saveV4Giveaway(ctx, data, by);
  });

export const v4CloseGiveawayFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("giveaways", "manager", { v4: true });
    const { closeV4Giveaway } = await import("./v4-giveaways.server");
    return closeV4Giveaway(ctx, data.id);
  });

export const v4DrawGiveawayFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("giveaways", "manager", { v4: true });
    const { drawV4Giveaway } = await import("./v4-giveaways.server");
    return drawV4Giveaway(ctx, data.id);
  });

export const v4RerollGiveawayFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        buyerId: z.string().uuid(),
        reason: z.string().trim().min(3).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("giveaways", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { rerollV4Giveaway } = await import("./v4-giveaways.server");
    return rerollV4Giveaway(ctx, data, by);
  });
