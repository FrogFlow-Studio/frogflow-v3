import { storefrontBase } from "@/core/tenant/custom-domain";
import { telegramApi } from "@/channels/telegram/api";
import { escapeHtml } from "@/channels/telegram/copy";
import { env } from "@/config/env";
import { reportError } from "@/lib/errors";
import { serviceDb } from "@/core/db/client.server";
import { isLocale } from "@/core/i18n/locale";
import { sellerIds } from "@/core/notify/recipients";
import { getSettings } from "@/core/settings/settings";
import { servedByV4 } from "@/core/tenant/directory";
import { tenantContext, tenantDirectory } from "@/core/tenant/resolve.server";
import type { Tenant } from "@/core/tenant/types";
import { startWhatsAppConversation } from "@/channels/zernio/api.server";
import { parseNotifyTemplate, templateParam } from "@/channels/zernio/outbox.server";
import { soleZernioAccount, zernioAccountsOf, zernioOutcome } from "@/v4/channels/senders.server";
import { postgrestV4Db, type V4Db } from "@/v4/core/db";
import {
  runV4Cron,
  type V4CronDeps,
  type V4CronJob,
  type V4Shop,
  type WhatsAppTemplateSend,
} from "@/v4/jobs/cron.server";
import type { SendOutcome } from "@/v4/core/cases/cases";

/**
 * Крон v4 поверх инфраструктуры v3: справочник арендаторов, токены ботов,
 * Zernio, чат оператора. Обслуживает только магазины с served_by = "v4";
 * пока таких нет, крон в базу не ходит (runV4Cron при пустом списке сразу выходит).
 */

const SCHEMA_NOT_EXPOSED = /schema must be one of|PGRST106/i;

/** Магазин обслуживает v4 (v3 его уже не трогает: servedByV2 ждёт "v2"). */
export { servedByV4 };

async function shopOf(t: Tenant): Promise<V4Shop> {
  const ctx = tenantContext(t);
  const st = await getSettings(ctx, [
    "admin_chat_id",
    "admin_locale",
    "whatsapp_bot_notify_template",
  ]);
  let telegram: V4Shop["telegram"] = null;
  try {
    telegram = telegramApi(ctx.secrets.telegramToken(), env().TELEGRAM_API_BASE);
  } catch {
    telegram = null; // Telegram-бот не подключён — пишем только в Zernio.
  }
  // VIP-бот v3 (второй бот магазина): запасной для клуба — группа, где он админ,
  // и участники, которые писали только ему. Токена нет — только основной бот.
  let clubTelegram: V4Shop["clubTelegram"] = null;
  if (t.modules.vip && t.settings.vip?.token_enc) {
    try {
      clubTelegram = telegramApi(ctx.secrets.vipToken(), env().TELEGRAM_API_BASE);
    } catch {
      clubTelegram = null;
    }
  }
  const locale = isLocale(st.admin_locale) ? st.admin_locale : (t.settings.default_locale ?? "ru");
  return {
    botId: t.id,
    telegram,
    clubTelegram,
    mainBot: t.settings.telegram?.username ?? null,
    zernio: {
      instagram: soleZernioAccount(t.settings.zernio, "instagram"),
      whatsapp: soleZernioAccount(t.settings.zernio, "whatsapp"),
    },
    zernioAll: {
      instagram: zernioAccountsOf(t.settings.zernio, "instagram"),
      whatsapp: zernioAccountsOf(t.settings.zernio, "whatsapp"),
    },
    sellerChatIds: sellerIds(st.admin_chat_id, t.ownerTelegramId),
    sellerLang: locale,
    waTemplate: parseNotifyTemplate(st.whatsapp_bot_notify_template),
    shopBase: storefrontBase(t, env().APP_URL),
  };
}

/** WhatsApp вне суток: шаблон продавца, текст — его параметр одной строкой (7.6). */
const whatsappTemplate: WhatsAppTemplateSend = async ({
  accountId,
  phone,
  template,
  text,
  scope,
}) =>
  zernioOutcome(
    await startWhatsAppConversation({
      accountId,
      phone,
      templateName: template.name,
      ...(template.language ? { templateLanguage: template.language } : {}),
      templateParams: [templateParam(text)],
      idempotencyScope: scope,
    }),
  );

/**
 * Магазины прохода. Сбой настроек одного магазина не валит проход остальным:
 * он уходит в учёт ошибок и в этот раз пропускается.
 */
export async function shopsOf(
  tenants: Tenant[],
  load: (t: Tenant) => Promise<V4Shop> = shopOf,
): Promise<V4Shop[]> {
  const settled = await Promise.allSettled(tenants.map(load));
  const out: V4Shop[] = [];
  for (const [i, r] of settled.entries()) {
    if (r.status === "fulfilled") out.push(r.value);
    else await reportError(r.reason, { where: "cron:v4:shop", botId: tenants[i]?.id });
  }
  return out;
}

/** Порог напоминания о корзине: модуль cart_reminder и cart_reminder_hours (по умолчанию 6, как v3). */
async function cartReminderHours(tenants: Tenant[]): Promise<Map<string, number>> {
  const { parseReminderHours } = await import("@/core/reminders/pure");
  const out = new Map<string, number>();
  for (const t of tenants) {
    if (!t.modules.cart_reminder) continue;
    // Настройки не прочитались — этот магазин в этот проход без напоминания, не весь крон.
    const st = await getSettings(tenantContext(t), ["cart_reminder_hours"]).catch(() => null);
    if (st) out.set(t.id, parseReminderHours(st.cart_reminder_hours));
  }
  return out;
}

/**
 * Письмо покупателю сайта через 3 часа без оплаты (155): как v3 web-remind — без
 * почты платформы и при выключенном оформлении на сайте магазину не пишем. Ссылка
 * — подписанная страница заказа v4 (/o4, 116), та же, что покупатель получил при
 * оформлении.
 */
async function webMailOf(t: Tenant): Promise<import("@/v4/jobs/web-remind").WebRemindShop | null> {
  const [mail, { webCheckoutSettings }] = await Promise.all([
    import("@/core/mail/mail.server"),
    import("@/core/storefront/web-customer"),
  ]);
  if (!mail.isMailConfigured() || !t.settings.slug) return null;
  const ctx = tenantContext(t);
  if (!(await webCheckoutSettings(ctx)).enabled) return null;
  const secret = env().SESSION_SECRET;
  if (!secret) return null;
  const [{ getSetting }, { formatMoney }, { payPageToken }] = await Promise.all([
    import("@/core/settings/settings"),
    import("@/core/money/money"),
    import("@/v4/channels/pay-page"),
  ]);
  const shopName = (await getSetting(ctx, "shop_name")) || t.name;
  const base = storefrontBase(t, env().APP_URL);
  return {
    send: async (o, hoursLeft) =>
      mail.smtpMailer({
        to: o.email,
        ...mail.unpaidOrderMail({
          orderNo: o.no,
          shopName,
          amount: formatMoney(o.dueMinor / 100, o.currency),
          url: `${base}/o4/${o.id}?t=${payPageToken(secret, t.id, o.id)}`,
          hoursLeft,
        }),
      }),
  };
}

async function operatorSend(text: string): Promise<SendOutcome> {
  const { sendOperatorAlert } = await import("@/app/operator/health-alerts.server");
  const r = await sendOperatorAlert(escapeHtml(text));
  if (r.ok) return "sent";
  return r.reason === "failed" && r.maybeSent ? "unknown" : "failed";
}

/** Отправка вебхука CRM (128): та же подпись, закреплённый адрес и проверка, что в v3. */
async function crmTools(): Promise<import("@/v4/jobs/crm-send").CrmTools> {
  const { postPinned, safeWebhookUrl, signBody } = await import("@/core/crm/webhook");
  return { post: postPinned, sign: signBody, safeUrl: safeWebhookUrl };
}

export async function runV4CronJob(
  job: V4CronJob,
  over: Partial<V4CronDeps> & { tenants?: Tenant[] } = {},
): Promise<Record<string, unknown>> {
  const tenants = (over.tenants ?? (await tenantDirectory(true))).filter(servedByV4);
  const db: V4Db = over.db ?? postgrestV4Db(serviceDb());
  try {
    return await runV4Cron(job, {
      db,
      botIds: tenants.map((t) => t.id),
      shops: () => shopsOf(tenants),
      cartReminderHours: () => cartReminderHours(tenants),
      giveawayStaff: async (botId) => {
        const t = tenants.find((x) => x.id === botId);
        if (!t) return [];
        const { giveawayStaff } = await import("@/app/admin/v4-giveaways.server");
        return giveawayStaff(tenantContext(t));
      },
      whatsappTemplate,
      crm: await crmTools(),
      webMail: async (botId) => {
        const t = tenants.find((x) => x.id === botId);
        // Настройки магазина не прочитались — этому магазину в этот проход без писем.
        if (!t) return null;
        return webMailOf(t).catch(async (e: unknown) => {
          await reportError(e, { where: "cron:v4:web-mail", botId });
          return null;
        });
      },
      moduleOn: (botId, key) => tenants.find((t) => t.id === botId)?.modules[key] === true,
      appUrl: env().APP_URL,
      operator: operatorSend,
      inbound: async (botId, payload) => {
        const t = tenants.find((x) => x.id === botId);
        if (!t) return; // магазин ушёл с v4 — событие не наше
        const { dispatchV4Zernio } = await import("@/v4/channels/dispatch.server");
        await dispatchV4Zernio(botId, payload, t);
      },
      pollInbox: async () => {
        const api = await import("@/channels/zernio/api.server");
        if (!api.zernioConfigured()) return { skipped: "zernio not configured" };
        const { pollV4Inbox } = await import("@/v4/channels/inbox-poll.server");
        // Общий срок меньше 120 с функции (CLAUDE.md).
        return pollV4Inbox(
          db,
          tenants,
          {
            listConversations: api.listInboxConversations,
            tail: (account, convo) => api.listConversationMessages(account, convo),
          },
          { deadline: Date.now() + 90_000 },
        );
      },
      telegramInbound: async (botId, update) => {
        const t = tenants.find((x) => x.id === botId);
        if (!t) return; // магазин ушёл с v4 — апдейт не наш
        const { dispatchV4Telegram } = await import("@/v4/channels/dispatch.server");
        await dispatchV4Telegram(botId, update, t);
      },
      ...over,
    });
  } catch (e) {
    // Схема v4 ещё не открыта в API — переезда не было, делать нечего.
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message))
      return { shops: tenants.length, skipped: "schema_not_exposed" };
    throw e;
  }
}
