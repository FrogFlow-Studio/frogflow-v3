import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PROFILE_FIELDS } from "@/v4/seller/settings";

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

/**
 * Все поля анкеты (PROFILE_FIELDS). Раньше схема знала только 5 из 8: zod молча
 * выбрасывал «Преимущества», «Примеры ответов» и «Часы ответа», и сохранение
 * стирало их в базе.
 */
export const sellerSettingsInput = z.object({
  profile: z.object(
    Object.fromEntries(PROFILE_FIELDS.map((k) => [k, text])) as Record<
      (typeof PROFILE_FIELDS)[number],
      typeof text
    >,
  ),
  spamWords: z.array(z.string().max(200)).max(500),
  version: z.string().regex(/^[0-9a-f]{32}$/),
});

export const saveV4SellerSettingsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => sellerSettingsInput.parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("admin", { v4: true });
    return (await import("./v4-seller.server")).saveV4Seller(ctx, data);
  });

/** Тихие часы и отпуск: уведомления продавцу ждут (057). Ставит администратор; модуль notify_in_bot, как в v3. */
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
    ).requireAdminModule("notify_in_bot", "admin", { v4: true });
    return (await import("./v4-seller.server")).saveV4Quiet(ctx, data);
  });

/** ИИ-проверка анкеты (идея 24): один вызов модели с баланса ИИ. Администратор и выше. */
export const v4ProfileCheckAiFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ lang: z.enum(["ru", "kk", "en", "uz"]) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("admin", { v4: true });
    return (await import("./v4-seller.server")).aiCheckV4Profile(ctx, data.lang);
  });
