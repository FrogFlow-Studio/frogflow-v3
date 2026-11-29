import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Помощник панели v4 (Ctrl+K). Наблюдатель тоже спрашивает: права проверяет
 * сам помощник по каждому действию (роль из сессии, assistant/actions.ts),
 * поэтому здесь requireAdmin, а не requireAdminRole. Бухгалтеру закрыто.
 */
export const v4AssistantFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        text: z.string().trim().min(1).max(4000),
        lang: z.enum(["ru", "kk", "en", "uz"]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdmin();
    const [role, actor] = await Promise.all([guards.adminRole(), guards.adminActor()]);
    const { askV4Assistant } = await import("./v4-assistant.server");
    return askV4Assistant(ctx, { ...data, role, actor });
  });
