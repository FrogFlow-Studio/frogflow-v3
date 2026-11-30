import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * «ИИ-продавец (v4)»: анкета продавца и стоп-слова магазина в схеме v4.
 * Смотреть может вся команда, сохранять — администратор и выше. Магазину,
 * которого нет в v4, страница показывает пояснение.
 */
export const v4SellerSettingsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  return (await import("./v4-seller.server")).loadV4Seller(ctx);
});

const text = z.string().max(2000).optional();

export const saveV4SellerSettingsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        profile: z.object({
          shop_name: text,
          about: text,
          payment_terms: text,
          delivery_terms: text,
          tone: text,
        }),
        spamWords: z.array(z.string().max(200)).max(500),
        version: z.string().regex(/^[0-9a-f]{32}$/),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("admin", { v4: true });
    return (await import("./v4-seller.server")).saveV4Seller(ctx, data);
  });

/** Тихие часы и отпуск: уведомления продавцу ждут (057). Ставит администратор. */
export const saveV4QuietFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        quietFrom: z.number().int().min(0).max(23).nullable(),
        quietTo: z.number().int().min(0).max(23).nullable(),
        awayUntil: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("admin", { v4: true });
    return (await import("./v4-seller.server")).saveV4Quiet(ctx, data);
  });
