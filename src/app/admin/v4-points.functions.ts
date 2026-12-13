import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** «Баллы (v4)»: модуль loyalty; просмотр — любая роль продавца, правка — от менеджера. */
export const v4PointsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("loyalty", undefined, { v4: true });
  const { loadV4Points } = await import("./v4-points.server");
  return loadV4Points(ctx);
});

export const v4SavePointsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({ earnPct: z.number().min(0).max(100), redeemPct: z.number().min(0).max(100) })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("loyalty", "manager", { v4: true });
    const { saveV4Points } = await import("./v4-points.server");
    return saveV4Points(ctx, data);
  });
