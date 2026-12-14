import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Урок сообщением боту (172), как v3 delivery.lessons_by_bot.
 * Смотрит вся команда, меняет менеджер и выше.
 */
export const v4LessonsByBotFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { lessonsByBot } = await import("@/v4/core/lessons-by-bot");
  const { v4DbOf } = await import("@/v4/core/db");
  return { on: await lessonsByBot(v4DbOf(ctx), ctx.tenant.id) };
});

export const v4SetLessonsByBotFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ on: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { setLessonsByBot } = await import("@/v4/core/lessons-by-bot");
    const { v4DbOf } = await import("@/v4/core/db");
    return { on: await setLessonsByBot(v4DbOf(ctx), { botId: ctx.tenant.id, on: data.on }) };
  });
