import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Примеры ниши в пустой каталог v4 и «Показать покупателям» (137, этап 10.7). */
export const v4ApplyStarterFn = createServerFn({ method: "POST" }).handler(async () => {
  const guards = await import("@/app/auth/guards.server");
  const ctx = await guards.requireAdminRole("manager", { v4: true });
  const { applyV4Starter } = await import("./v4-starter.server");
  return applyV4Starter(ctx);
});

export const v4PublishProductFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { publishV4Product } = await import("./v4-starter.server");
    return publishV4Product(ctx, data.productId);
  });
