import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** «Оценки (v4)»: модуль review_request; просмотр — любая роль продавца, правка — от менеджера. */
export const v4ReviewsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ page: z.number().int().min(0).max(10_000) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("review_request", undefined, { v4: true });
    const { loadV4Reviews } = await import("./v4-reviews.server");
    return loadV4Reviews(ctx, data.page);
  });

export const v4SaveReviewAskDaysFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ days: z.number().int().min(1).max(30) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("review_request", "manager", { v4: true });
    const { saveV4ReviewAskDays } = await import("./v4-reviews.server");
    return saveV4ReviewAskDays(ctx, data.days);
  });
