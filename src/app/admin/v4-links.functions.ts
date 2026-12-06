import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { LINKS_MAX } from "@/v4/seller/product-links";

/**
 * «С этим берут» (064), модуль upsell: смотреть связанные товары — вся команда,
 * менять — менеджер и выше. Сохранение заменяет список целиком (до трёх).
 */
export const v4ProductLinksFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("upsell", undefined, { v4: true });
    const { loadV4ProductLinks } = await import("./v4-links.server");
    return loadV4ProductLinks(ctx, data.productId);
  });

export const v4SetProductLinksFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        related: z.array(z.string().uuid()).max(LINKS_MAX),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("upsell", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { saveV4ProductLinks } = await import("./v4-links.server");
    return saveV4ProductLinks(ctx, { ...data, by });
  });
