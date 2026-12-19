import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { UserError } from "@/core/i18n/user-error";

/** Уведомления продавцу: матрица «событие → канал», тихие часы, дайджест (core/notify/prefs). */
const admin = async () => (await import("@/app/auth/guards.server")).requireAdmin();

/** Какие уведомления продавец получает в Telegram и на почту. */
export const notifyPrefsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await admin();
  const { loadNotifyPrefs } = await import("@/core/notify/prefs");
  const { isMailConfigured } = await import("@/core/mail/mail.server");
  return { prefs: await loadNotifyPrefs(ctx), mail: isMailConfigured(), timezone: ctx.timezone };
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** Настроить уведомления продавцу (по видам: Telegram, почта). */
export const saveNotifyPrefsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        kinds: z.record(z.string(), z.object({ telegram: z.boolean(), email: z.boolean() })),
        email: z.string().max(200),
        quiet: z.object({ from: time, to: time }).nullable(),
        digest: z.object({ enabled: z.boolean(), hour: z.number().int().min(0).max(23) }),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("notify_in_bot", "admin");
    const { NOTIFY_KINDS, defaultNotifyPrefs, saveNotifyPrefs, urgentWithoutTelegram } =
      await import("@/core/notify/prefs");
    // Срочное (заказ, сбой выдачи, жалоба) всегда идёт в Telegram: «только почта» его теряла бы.
    if (urgentWithoutTelegram(data.kinds).length)
      throw new UserError(
        "err.notify.urgentTelegram",
        "Срочные события (заказ, сбой выдачи, жалоба) нельзя отключить в Telegram: они всегда приходят туда, почта — дополнительно.",
      );
    const prefs = defaultNotifyPrefs();
    for (const k of NOTIFY_KINDS) if (data.kinds[k]) prefs.kinds[k] = data.kinds[k]!;
    prefs.email = data.email.trim();
    prefs.quiet = data.quiet;
    prefs.digest = data.digest;
    await saveNotifyPrefs(ctx, prefs);
    return { ok: true };
  });

/** Порог «заканчивается на складе» для магазина (core/catalog/low-stock); модуль «Склад», настраивает владелец. */
export const lowStockFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdminModule("stock");
  const { loadThresholds, loadShowToBuyer } = await import("@/core/catalog/low-stock");
  return {
    threshold: (await loadThresholds(ctx, null)).shop,
    showToBuyer: await loadShowToBuyer(ctx),
  };
});

/** Порог «мало на складе» и показывать ли покупателю остаток. */
export const saveLowStockFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({ threshold: z.number().int().min(0).max(100_000), showToBuyer: z.boolean() })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("stock", "admin");
    const { saveShopThreshold, saveShowToBuyer } = await import("@/core/catalog/low-stock");
    await saveShopThreshold(ctx, data.threshold);
    await saveShowToBuyer(ctx, data.showToBuyer);
    return { ok: true };
  });

/** «Проверить уведомления»: тестовое сообщение каждому получателю по каждому каналу, итог по каждому. */
export const checkNotifyFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ locale: z.enum(["ru", "kk", "en", "uz"]) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdminRole("admin");
    // Не чаще раза в 20 с на магазин (общая запись в базе): проверка шлёт настоящие сообщения.
    if (!(await (await import("@/core/notify/check")).claimNotifyCheck(ctx)))
      throw new UserError(
        "err.notify.checkTooOften",
        "Проверка только что запускалась — подождите несколько секунд.",
      );
    const [{ runNotifyCheck, checkText }, { loadNotifyPrefs }, { adminRecipients }] =
      await Promise.all([
        import("@/core/notify/check"),
        import("@/core/notify/prefs"),
        import("@/core/notify/recipients"),
      ]);
    const { adminTelegramApi } = await import("@/channels/telegram/notify");
    const { smtpMailer, isMailConfigured } = await import("@/core/mail/mail.server");
    const { pushAdmins, vapidFromEnv } = await import("@/core/push/admin-push");
    const text = checkText(data.locale);
    const api = adminTelegramApi(ctx);
    const lines = await runNotifyCheck(await loadNotifyPrefs(ctx), {
      hasBot: Boolean(api),
      recipients: api ? await adminRecipients(ctx) : [],
      sendTelegram: (chatId) => api!.call("sendMessage", { chat_id: chatId, text }),
      mailConfigured: isMailConfigured(),
      // Письмо могло дойти и при сбое — повторов нет; предел ожидания меньше бюджета функции.
      sendMail: async (to) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            smtpMailer({ to, subject: "FrogFlow", text, html: text }),
            new Promise<{ ok: boolean; error: string }>((r) => {
              timer = setTimeout(() => r({ ok: false, error: "timeout" }), 25_000);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      },
      pushConfigured: Boolean(vapidFromEnv()),
      sendPush: () =>
        pushAdmins(ctx, {
          title: "FrogFlow",
          body: text.replace(/^✅ /, ""),
          url: "/admin/settings",
          tag: "notify-check",
        }),
    });
    return { lines };
  });
