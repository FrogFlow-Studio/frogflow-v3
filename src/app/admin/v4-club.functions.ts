import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CLUB_WARN_MAX } from "@/v4/core/club-warn";

/**
 * Клубы (164): за сколько дней до конца срока напомнить продлить — одно на все
 * клубы магазина, как VIP v3. Смотрит вся команда, меняет менеджер и выше.
 */
export const v4ClubWarnDaysFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { clubWarnDays } = await import("@/v4/core/club-warn");
  const { v4DbOf } = await import("@/v4/core/db");
  return clubWarnDays(v4DbOf(ctx), ctx.tenant.id);
});

export const v4SetClubWarnDaysFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        first: z.number().int().min(1).max(CLUB_WARN_MAX),
        second: z.number().int().min(1).max(CLUB_WARN_MAX).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { setClubWarnDays } = await import("@/v4/core/club-warn");
    const { v4DbOf } = await import("@/v4/core/db");
    return setClubWarnDays(v4DbOf(ctx), { botId: ctx.tenant.id, ...data });
  });
