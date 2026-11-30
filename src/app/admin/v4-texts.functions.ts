import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { TEXT_LANGS } from "@/v4/seller/product-texts";

/**
 * Перевод карточки на 4 языка (065): смотреть переводы — вся команда; черновик ИИ
 * и сохранение — менеджер и выше. Черновик ничего не сохраняет.
 */
export const v4ProductTextsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4ProductTexts } = await import("./v4-texts.server");
    return loadV4ProductTexts(ctx, data.productId);
  });

export const v4TranslateProductFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { translateV4Product } = await import("./v4-texts.server");
    return translateV4Product(ctx, data.productId);
  });

export const v4SaveProductTextFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        lang: z.enum(TEXT_LANGS),
        title: z.string().max(200),
        description: z.string().max(4000).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { saveV4ProductText } = await import("./v4-texts.server");
    return saveV4ProductText(ctx, { ...data, by });
  });
