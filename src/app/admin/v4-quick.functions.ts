import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Быстрые ответы (059): смотреть — вся команда, добавлять и удалять — менеджер и выше. */
export const v4QuickRepliesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { loadV4Quick } = await import("./v4-quick.server");
  return loadV4Quick(ctx);
});

export const v4AddQuickReplyFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        title: z.string().trim().min(1).max(60),
        body: z.string().trim().min(1).max(2000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { addV4Quick } = await import("./v4-quick.server");
    return addV4Quick(ctx, { ...data, by });
  });

export const v4DeleteQuickReplyFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { deleteV4Quick } = await import("./v4-quick.server");
    return deleteV4Quick(ctx, data.id);
  });
