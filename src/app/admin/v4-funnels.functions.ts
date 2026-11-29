import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Список воронок v4 на экране рассылок. Смотреть может вся команда. */
export const v4FunnelsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin();
  const { loadV4Funnels } = await import("./v4-funnels.server");
  return loadV4Funnels(ctx);
});

/** Пуск рассылки. Номер запуска один раз. Начинается с роли менеджера. */
export const v4BroadcastFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        funnelId: z.string().uuid(),
        runId: z.string().trim().min(8).max(80),
        chatId: z.string().trim().min(1).max(64),
        lang: z.enum(["ru", "kk", "en", "uz"]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdminRole("manager");
    const { runV4Broadcast } = await import("./v4-funnels.server");
    return runV4Broadcast(ctx, data);
  });
