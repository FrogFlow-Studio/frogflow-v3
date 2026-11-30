import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Поиск палитры Ctrl+K в магазине v4: заказы, товары, покупатели (без модели). */
export const v4SearchFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ q: z.string().trim().min(1).max(100) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { searchV4Panel } = await import("./v4-search.server");
    return searchV4Panel(ctx, data.q);
  });
