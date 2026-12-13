import { createFileRoute } from "@tanstack/react-router";
import { env } from "@/config/env";
import { verifyTelegramWebhookHeader } from "@/channels/telegram/secret";
import { previewWebhookResponse } from "@/lib/preview";

/**
 * Вебхук бот-создателя платформы (Telegram Managed Bots, этап 10.9): только
 * апдейты managed_bot. Подпись — секрет из WEBHOOK_SECRET; без неё 403.
 * Сбой подключения — 500: заявка вернулась, Telegram повторит апдейт.
 */
export const Route = createFileRoute("/api/telegram-manager")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const preview = previewWebhookResponse();
        if (preview) return preview;
        const { MANAGER_SECRET_ID, processManagerUpdate } =
          await import("@/app/operator/managed-bot.server");
        if (
          !verifyTelegramWebhookHeader(
            request.headers.get("x-telegram-bot-api-secret-token"),
            MANAGER_SECRET_ID,
            env().WEBHOOK_SECRET,
          )
        )
          return new Response("forbidden", { status: 403 });
        let update: unknown;
        try {
          update = await request.json();
        } catch {
          return new Response("bad json", { status: 400 });
        }
        try {
          await processManagerUpdate(update);
          return new Response("ok");
        } catch (e) {
          const { reportError } = await import("@/lib/errors");
          await reportError(e, { where: "telegram-manager" });
          return new Response("error", { status: 500 });
        }
      },
    },
  },
});
