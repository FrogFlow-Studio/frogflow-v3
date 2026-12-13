import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Поздравление с днём рождения v4 (143): модуль funnel; просмотр — любая роль, правка — от менеджера. */
export const v4BirthdayFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("funnel", undefined, { v4: true });
  const { birthdayGreeting } = await import("@/v4/core/birthday");
  const { v4DbOf } = await import("@/v4/core/db");
  return birthdayGreeting(v4DbOf(ctx), ctx.tenant.id);
});

export const v4SaveBirthdayFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        enabled: z.boolean(),
        text: z.string().min(1).max(2000),
        promo: z.string().max(40),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("funnel", "manager", { v4: true });
    const { setBirthdayGreeting } = await import("@/v4/core/birthday");
    const { v4DbOf } = await import("@/v4/core/db");
    return setBirthdayGreeting(v4DbOf(ctx), ctx.tenant.id, data);
  });

/** День рождения покупателя: «15.03» и т.п.; пусто — стереть. Неверная дата — отказ без записи. */
export const v4SetBuyerBirthdayFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ buyerId: z.string().uuid(), day: z.string().max(20) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { parseBirthdayDay, setBuyerBirthday } = await import("@/v4/core/birthday");
    const { v4DbOf } = await import("@/v4/core/db");
    const raw = data.day.trim();
    const day = raw === "" ? null : parseBirthdayDay(raw);
    if (raw !== "" && !day) return { ok: false as const, code: "birthday_bad" as const };
    return setBuyerBirthday(v4DbOf(ctx), ctx.tenant.id, data.buyerId, day);
  });
