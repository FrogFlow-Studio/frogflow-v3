import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Карточка покупателя v4. Смотреть может вся команда, включая бухгалтера нет: страница покупателя и так за requireAdmin. */
export const v4BuyerCardFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({
        telegramId: z.string().trim().min(1).max(64),
        lang: z.enum(["ru", "kk", "en", "uz"]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4BuyerCard } = await import("./v4-buyer.server");
    return loadV4BuyerCard(ctx, data);
  });

/** Раздел «Покупатели (v4)»: страница покупателей по ключу (created_at, id). */
export const v4BuyersFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({
        afterAt: z.string().trim().min(1).max(64).optional(),
        afterId: z.string().uuid().optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4Buyers } = await import("./v4-buyer.server");
    return loadV4Buyers(ctx, data);
  });
