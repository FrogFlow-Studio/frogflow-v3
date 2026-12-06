import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Список воронок v4 на экране рассылок. Смотреть может вся команда. */
export const v4FunnelsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { loadV4Funnels } = await import("./v4-funnels.server");
  return loadV4Funnels(ctx);
});

/**
 * Рассылка покупателям Telegram. Номер запуска: тот же номер второй карточки
 * никому не шлёт и продолжает с тех, до кого не дошли. Роль менеджера.
 */
export const v4BroadcastFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        funnelId: z.string().uuid(),
        runId: z.string().trim().min(8).max(80),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("broadcasts", "manager", { v4: true });
    const { runV4Broadcast } = await import("./v4-funnels.server");
    return runV4Broadcast(ctx, data);
  });
