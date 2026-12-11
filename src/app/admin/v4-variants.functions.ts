import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Варианты товара v4 (096, разбор 22.16): смотреть — вся команда, менять —
 * менеджер и выше, как цену товара (v4SaveProductFn).
 */

export const v4VariantsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4Variants } = await import("./v4-variants.server");
    return loadV4Variants(ctx, data.productId);
  });

export const v4SaveVariantFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        label: z.string().trim().min(1).max(60),
        priceMinor: z.number().int().min(0).max(100_000_000_000),
        variantId: z.string().uuid().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { saveV4Variant } = await import("./v4-variants.server");
    return saveV4Variant(ctx, data);
  });

export const v4SetVariantActiveFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ variantId: z.string().uuid(), active: z.boolean() }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { setV4VariantActive } = await import("./v4-variants.server");
    return setV4VariantActive(ctx, data);
  });
