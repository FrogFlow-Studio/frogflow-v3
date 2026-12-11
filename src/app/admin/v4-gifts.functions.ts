import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Сертификат одному покупателю. Рассылку не запускает. Роль менеджера, модуль gift_certificates. */
export const v4IssueGiftFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        code: z.string().trim().min(3).max(32),
        faceMinor: z.number().int().positive(),
        currency: z.string().regex(/^[A-Z]{3}$/),
        buyerId: z.string().uuid().nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("gift_certificates", "manager", { v4: true });
    const { issueGift } = await import("@/v4/seller/gifts");
    const { v4DbOf } = await import("@/v4/core/db");
    return issueGift(v4DbOf(ctx), {
      botId: ctx.tenant.id,
      code: data.code,
      faceMinor: data.faceMinor,
      currency: data.currency,
      buyerId: data.buyerId,
      servedBy: ctx.tenant.settings?.served_by,
    });
  });

/**
 * Погашение сертификата. Бухгалтер видит деньги и гасит. Рассылку не запускает.
 * Наблюдатель не пишет. Модуль gift_certificates.
 */
export const v4RedeemGiftFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        code: z.string().trim().min(3).max(32),
        orderId: z.string().uuid(),
        buyerId: z.string().uuid(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { ctx } = await (
      await import("@/app/auth/guards.server")
    ).requireAdminFinance({ edit: true, v4: true });
    if (!ctx.tenant.modules.gift_certificates) {
      const { UserError } = await import("@/core/i18n/user-error");
      throw new UserError("err.auth.moduleOff", "Модуль «{module}» не подключён к вашему тарифу.", {
        module: "gift_certificates",
      });
    }
    const { redeemGift } = await import("@/v4/seller/gifts");
    const { v4DbOf } = await import("@/v4/core/db");
    return redeemGift(v4DbOf(ctx), {
      botId: ctx.tenant.id,
      code: data.code,
      orderId: data.orderId,
      buyerId: data.buyerId,
      servedBy: ctx.tenant.settings?.served_by,
    });
  });
