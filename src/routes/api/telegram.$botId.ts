import { createFileRoute } from "@tanstack/react-router";
import { previewWebhookResponse } from "@/lib/preview";
import { env } from "@/config/env";
import { verifyTelegramWebhookHeader } from "@/channels/telegram/secret";
import { runInBackground } from "@/lib/background";

/**
 * Один вебхук на всех ботов: /api/telegram/<bot_id>. Подпись — секрет,
 * выведенный из bot_id и WEBHOOK_SECRET (channels/telegram/secret.ts).
 * Fail-closed: без верного заголовка ничего не читаем и не отвечаем 200.
 */
export const Route = createFileRoute("/api/telegram/$botId")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const preview = previewWebhookResponse();
        if (preview) return preview;
        const botId = params.botId;
        if (!/^[0-9a-f-]{36}$/i.test(botId)) return new Response("not found", { status: 404 });
        if (
          !verifyTelegramWebhookHeader(
            request.headers.get("x-telegram-bot-api-secret-token"),
            botId,
            env().WEBHOOK_SECRET,
          )
        ) {
          return new Response("forbidden", { status: 403 });
        }
        let update: unknown;
        try {
          update = await request.json();
        } catch {
          return new Response("bad json", { status: 400 });
        }

        const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
        const tenant = await resolveTenant({ by: "id", value: botId });
        const { laneOf } = await import("@/core/tenant/directory");
        if (tenant && laneOf(tenant.settings.served_by) === "v4") {
          // v4: только поставить апдейт в очередь (одна вставка) и ответить; ход — в фоне,
          // недожитое добирает крон v4 (v4/channels/telegram-queue, разбор 4.6).
          const { queueV4Telegram } = await import("@/v4/channels/dispatch.server");
          // Лимит частоты от одного покупателя — как у v2 (разбор 4.2): спам не бьёт
          // в ход магазина и базу без потолка; продавцы лимиту не подчиняются.
          const { telegramInboundAllowed } = await import("@/channels/telegram/inbound-limit");
          const v4ctx = tenantContext(tenant);
          const admitted = await telegramInboundAllowed(v4ctx, update as never, async (html) => {
            const { notifyAdminsHtml } = await import("@/channels/telegram/notify");
            await runInBackground(async () => {
              await notifyAdminsHtml(v4ctx, html, { kind: "system" });
            }, "telegram.flood");
          });
          if (!admitted) return new Response("ok");
          let queued: { run: () => Promise<void> } | null;
          try {
            queued = await queueV4Telegram(tenant, update);
          } catch (e) {
            if (e instanceof Error && e.message === "v4 not connected") {
              // Схема v4 не открыта или миграция не накатана: Telegram повторит, оператор видит.
              const { reportError } = await import("@/lib/errors");
              await reportError(e, { where: "telegram:v4", botId });
              return new Response("v4 not connected", {
                status: 503,
                headers: { "retry-after": "60" },
              });
            }
            throw e;
          }
          if (queued) await runInBackground(queued.run, "telegram.v4");
          return new Response("ok");
        }
        // Клиент на v1: его вебхук не должен быть здесь. Не найден или ни
        // разу не был на v2 — отвечаем 200, чтобы Telegram не копил очередь, и
        // пишем в журнал (вебхук переставлен неправильно). Явно возвращён на
        // v1 (откат) — 503: до того, как деплой v1 заберёт вебхук, Telegram
        // держит обновления у себя и отдаст их v1, а не теряет.
        if (!tenant || laneOf(tenant.settings.served_by) !== "v2") {
          console.warn(
            `[telegram] update for ${botId} ignored: tenant ${tenant ? "served by v1" : "not found"}`,
          );
          if (laneOf(tenant?.settings.served_by) === "v1")
            return new Response("served by v1", { status: 503, headers: { "retry-after": "60" } });
          return new Response("ok");
        }

        const ctx = tenantContext(tenant);
        // Повтор того же update_id (Telegram не дождался ответа) — второго
        // ответа покупателю не будет. Метку ставим до ответа 200 на обеих
        // ветках, иначе повтор успеет проскочить, пока первый идёт в фоне.
        const { claimTelegramUpdate } = await import("@/channels/telegram/dedupe");
        if (!(await claimTelegramUpdate(ctx, (update as { update_id?: number }).update_id)))
          return new Response("ok");

        // Лимит частоты от одного покупателя — до обработки, чтобы спамер не
        // выбирал общий лимит консультанта за всех (core/customers/inbound-rate).
        const { telegramInboundAllowed } = await import("@/channels/telegram/inbound-limit");
        const allowed = await telegramInboundAllowed(ctx, update as never, async (html) => {
          const { notifyAdminsHtml } = await import("@/channels/telegram/notify");
          await runInBackground(async () => {
            await notifyAdminsHtml(ctx, html, { kind: "system" });
          }, "telegram.flood");
        });
        if (!allowed) return new Response("ok");

        const run = async () => {
          const { telegramApi } = await import("@/channels/telegram/api");
          const { handleTelegramUpdate } = await import("@/channels/telegram/handle-update");
          await handleTelegramUpdate(
            ctx,
            telegramApi(ctx.secrets.telegramToken(), env().TELEGRAM_API_BASE),
            update as never,
          );
        };

        // Чек и подтверждение продавца могут занять минуты (выдача файлов):
        // отвечаем Telegram сразу, чтобы он не повторил то же обновление.
        const u = update as {
          callback_query?: { data?: string };
          message?: { photo?: unknown; document?: unknown };
        };
        const slow =
          /^(confirm|reject|resend):/.test(u.callback_query?.data ?? "") ||
          Boolean(u.message?.photo || u.message?.document);
        if (slow) {
          await runInBackground(run, "telegram.update");
          return new Response("ok");
        }
        await run();
        return new Response("ok");
      },
    },
  },
});
