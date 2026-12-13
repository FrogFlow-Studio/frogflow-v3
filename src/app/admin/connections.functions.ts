import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { UserError } from "@/core/i18n/user-error";

/**
 * Админка продавца: подключение Telegram и Zernio (Instagram, WhatsApp).
 * Каждая серверная функция начинается с гварда (requireAdmin…): контекст
 * арендатора берётся из сессии, подключение к базе — под его ролью.
 */

// Подключения и зоны доставки — общие настройки обеих версий: открыты и магазину на v4.
const admin = async () => (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });

/** Настройки магазина — владельцу и администратору; тариф, платежи, команда и удаление — только владельцу. */
const adminLevel = async () =>
  (await import("@/app/auth/guards.server")).requireAdminRole("admin", { v4: true });

/* ── Telegram из админки ─────────────────────────────────────────── */

export const telegramStateFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await admin();
  const { webhookState } = await import("@/app/operator/operator.server");
  const { servedByV4 } = await import("@/core/tenant/directory");
  // Бот без BotFather (10.9) — пока только магазинам v4 и если оператор завёл бот-создателя.
  const managed =
    servedByV4(ctx.tenant) &&
    (await (await import("@/app/operator/managed-bot.server")).managerBotStatus()).configured;
  return {
    connected: Boolean(ctx.tenant.telegramTokenEnc),
    username: ctx.tenant.settings.telegram?.username ?? null,
    servedBy: ctx.tenant.settings.served_by ?? null,
    webhook: await webhookState(ctx.tenant.id),
    managed,
  };
});

/**
 * «Создать бота без BotFather» (Managed Bots, 10.9): заявка магазина v4 на
 * предложенное имя и ссылка t.me/newbot. Бота создаёт и владеет им продавец;
 * токен приходит бот-создателю платформы, бот подключается сам.
 */
export const v4ManagedBotLinkFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await adminLevel();
  const { servedByV4 } = await import("@/core/tenant/directory");
  if (!servedByV4(ctx.tenant)) return { ok: false as const, code: "not_v4" as const };
  const { managerBotStatus } = await import("@/app/operator/managed-bot.server");
  const manager = await managerBotStatus();
  if (!manager.configured || !manager.username)
    return { ok: false as const, code: "not_configured" as const };
  const { claimManagedBot, managedBotLink, suggestedBotUsername } =
    await import("@/v4/channels/managed-bots");
  const { v4DbOf } = await import("@/v4/core/db");
  const username = suggestedBotUsername(ctx.tenant.settings.slug || ctx.tenant.name, ctx.tenant.id);
  const r = await claimManagedBot(v4DbOf(ctx), {
    botId: ctx.tenant.id,
    username,
    ownerTg: ctx.tenant.ownerTelegramId,
  });
  if (!r.ok) return { ok: false as const, code: r.code };
  return {
    ok: true as const,
    username,
    link: managedBotLink(manager.username, username, ctx.tenant.name),
  };
});

/** Instagram и WhatsApp: подключённые аккаунты Zernio из снимка в настройках клиента. */
export const zernioStateFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await admin();
  const { zernioConfigured } = await import("@/channels/zernio/api.server");
  const z = ctx.tenant.settings.zernio;
  return {
    configured: zernioConfigured(),
    accounts: z?.accounts ?? [],
    manualIds: (z?.account_ids ?? []).filter((id) => !(z?.accounts ?? []).some((a) => a.id === id)),
    syncedAt: z?.synced_at ?? null,
  };
});

export const zernioConnectLinkFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ platform: z.enum(["instagram", "whatsapp"]) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    if (!ctx.tenant.modules[data.platform])
      throw new UserError(
        "err.admin.channelOff",
        "Этот канал не подключён к вашему тарифу — оставьте заявку в «Модулях».",
      );
    const { connectLink } = await import("@/channels/zernio/connect.server");
    return { url: await connectLink(ctx.tenant, data.platform) };
  });

export const syncZernioAccountsFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await adminLevel();
  const { syncAccounts } = await import("@/channels/zernio/connect.server");
  const r = await syncAccounts(ctx.tenant);
  // Новый аккаунт Instagram получает быстрые вопросы сразу, а не с кроном.
  const { refreshIceBreakers } = await import("@/channels/zernio/ice-breakers.server");
  await refreshIceBreakers(ctx.tenant.id);
  return r;
});

const wizardPlatform = z.object({ platform: z.enum(["instagram", "whatsapp"]) });

/** Мастер подключения канала: что записано (без обращений к Zernio). */
export const wizardStateFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await admin();
  const { wizardSnapshot } = await import("@/channels/zernio/wizard.server");
  return { entries: wizardSnapshot(ctx) };
});

/** Шаг «войдите»: ссылка входа Zernio или причина, почему её нет (только владелец). */
export const wizardStartFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => wizardPlatform.parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    if (!ctx.tenant.modules[data.platform])
      throw new UserError(
        "err.admin.channelOff",
        "Этот канал не подключён к вашему тарифу — оставьте заявку в «Модулях».",
      );
    const { startWizard } = await import("@/channels/zernio/wizard.server");
    return startWizard(ctx, data.platform);
  });

/** «Проверить»: аккаунт, вебхук и тестовое сообщение; ставит мастер на нужный шаг. */
export const wizardCheckFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => wizardPlatform.parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    if (!ctx.tenant.modules[data.platform])
      throw new UserError(
        "err.admin.channelOff",
        "Этот канал не подключён к вашему тарифу — оставьте заявку в «Модулях».",
      );
    const { checkWizard } = await import("@/channels/zernio/wizard.server");
    return checkWizard(ctx, data.platform);
  });

/**
 * Отключить Instagram или WhatsApp от магазина (только владелец): бот
 * перестаёт отвечать и слать в этот аккаунт, можно подключить другой.
 * Переписка, заказы и покупатели остаются.
 */
export const disconnectZernioAccountFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ accountId: z.string().trim().min(1).max(100) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { disconnectAccount } = await import("@/channels/zernio/connect.server");
    return disconnectAccount(ctx.tenant, data.accountId);
  });

/** Продавец подключает бота сам: токен → getMe → шифрование → вебхук на эту платформу. */
export const connectTelegramAdminFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({ token: z.string().regex(/^\d+:[\w-]{30,}$/, "Не похоже на токен BotFather") })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { connectTelegram, reinstallWebhook, setServedBy } =
      await import("@/app/operator/operator.server");
    const { servedByV4 } = await import("@/core/tenant/directory");
    const r = await connectTelegram(ctx.tenant.id, data.token, "admin");
    // Магазин v4 линию не меняет (переводит только пульт переезда): вебхук на новый токен.
    const webhook = servedByV4(ctx.tenant)
      ? await reinstallWebhook(ctx.tenant.id, "admin")
      : await setServedBy(ctx.tenant.id, "v2", "admin");
    return { username: r.username, webhook };
  });
