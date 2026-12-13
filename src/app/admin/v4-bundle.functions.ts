import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { BUNDLE_PARTS_MAX, BUNDLE_QTY_MAX } from "@/v4/core/bundle-product";

/**
 * Товар-набор (122), модуль bundles: смотреть состав — вся команда, менять —
 * менеджер и выше. Сохранение заменяет состав целиком; пустой — товар снова обычный.
 */
export const v4ProductBundleFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("bundles", undefined, { v4: true });
    const { productBundle } = await import("@/v4/core/bundle-product");
    const { v4DbOf } = await import("@/v4/core/db");
    return productBundle(v4DbOf(ctx), ctx.tenant.id, data.productId);
  });

export const v4SetProductBundleFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        parts: z
          .array(
            z.object({
              productId: z.string().uuid(),
              qty: z.number().int().min(1).max(BUNDLE_QTY_MAX),
            }),
          )
          .max(BUNDLE_PARTS_MAX),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("bundles", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { setProductBundle } = await import("@/v4/core/bundle-product");
    const { v4DbOf } = await import("@/v4/core/db");
    return setProductBundle(v4DbOf(ctx), { botId: ctx.tenant.id, ...data, by });
  });
