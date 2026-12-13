import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Возвратные продажи v4 (125): модуль winback; просмотр — любая роль, правка — от менеджера. */
export const v4WinbackFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("winback", undefined, { v4: true });
  const { winbackSettings } = await import("@/v4/core/winback");
  const { v4DbOf } = await import("@/v4/core/db");
  return winbackSettings(v4DbOf(ctx), ctx.tenant.id);
});

export const v4SaveWinbackFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        enabled: z.boolean(),
        days1: z.number().int().min(3).max(365),
        text1: z.string().min(1).max(1000),
        days2: z.number().int().min(4).max(365).nullable(),
        text2: z.string().min(1).max(1000),
        promo: z.string().max(40),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("winback", "manager", { v4: true });
    const { setWinback } = await import("@/v4/core/winback");
    const { v4DbOf } = await import("@/v4/core/db");
    return setWinback(v4DbOf(ctx), ctx.tenant.id, data);
  });
