import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Счёт в чат покупателя. Роль менеджера. Повтор той же паре заказ+чат молчит. */
export const v4PayRequestFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        orderId: z.string().uuid(),
        chatId: z.string().trim().min(1).max(80),
        amountMinor: z.number().int().positive(),
        currency: z.string().regex(/^[A-Z]{3}$/),
        lang: z.enum(["ru", "kk", "en", "uz"]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { issuePayRequest } = await import("@/v4/seller/pay-request");
    const { v4DbOf } = await import("@/v4/core/db");
    const { laneOf } = await import("@/core/tenant/directory");
    const { telegramApi } = await import("@/channels/telegram/api");
    const { env } = await import("@/config/env");
    const { postTelegramCard } = await import("@/v4/channels/senders.server");
    let token = "";
    try {
      token = ctx.secrets.telegramToken();
    } catch {
      token = "";
    }
    if (!token) return { ok: false as const, code: "no_telegram" as const };
    const api = telegramApi(token, env().TELEGRAM_API_BASE);
    return issuePayRequest(
      v4DbOf(ctx),
      {
        botId: ctx.tenant.id,
        orderId: data.orderId,
        chatId: data.chatId,
        amountMinor: data.amountMinor,
        currency: data.currency,
        lang: data.lang,
        servedBy: laneOf(ctx.tenant.settings?.served_by) === "v4" ? "v4" : "v2",
      },
      async (card) =>
        (
          await postTelegramCard(api, {
            chatId: data.chatId,
            text: card.text,
            buttons: card.buttons,
          })
        ).outcome,
    );
  });
