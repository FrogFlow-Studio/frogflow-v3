import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Ограниченные предложения (132): модуль limited_offers; просмотр — любая роль, правка — от менеджера. */
export const v4LimitedOffersFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("limited_offers", undefined, { v4: true });
  const { loadV4LimitedOffers } = await import("./v4-offers.server");
  return loadV4LimitedOffers(ctx);
});

export const v4SaveLimitedOfferFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        percent: z.number().int().min(1).max(99).nullable(),
        newPriceMinor: z.number().int().min(0).max(1e13).nullable(),
        startsAt: z.string().datetime({ offset: true }).nullable(),
        endsAt: z.string().datetime({ offset: true }),
        limit: z.number().int().min(1).max(100_000).nullable(),
        title: z.string().max(120).nullable(),
      })
      .refine((v) => (v.percent == null) !== (v.newPriceMinor == null))
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("limited_offers", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { saveLimitedOffer } = await import("@/v4/core/limited-offers");
    const { v4DbOf } = await import("@/v4/core/db");
    return saveLimitedOffer(v4DbOf(ctx), { botId: ctx.tenant.id, ...data, by });
  });

export const v4StopLimitedOfferFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("limited_offers", "manager", { v4: true });
    const { stopLimitedOffer } = await import("@/v4/core/limited-offers");
    const { v4DbOf } = await import("@/v4/core/db");
    return stopLimitedOffer(v4DbOf(ctx), ctx.tenant.id, data.id);
  });

/** «Позвать покупателей» (144): одна рассылка на акцию, от менеджера. */
export const v4AnnounceLimitedOfferFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("limited_offers", "manager", { v4: true });
    const { announceLimitedOffer } = await import("@/v4/core/limited-offers");
    const { v4DbOf } = await import("@/v4/core/db");
    return announceLimitedOffer(v4DbOf(ctx), ctx.tenant.id, data.id);
  });
