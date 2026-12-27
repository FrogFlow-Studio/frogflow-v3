import { env } from "@/config/env";
import type { MetaChannel } from "@/core/builder/chat-id";
import { bookingTables } from "@/core/builder/calendar.server";
import { calendarKey, linkKey, renewLinkKey } from "@/core/builder/link-key.server";
import { loadSpec } from "@/core/builder/live.server";
import { patchTenantSettings, type TenantContext } from "@/core/tenant/resolve.server";
import { assertBuilderOn } from "./builder.server";
import { UserError } from "@/core/i18n/user-error";
import { live, readyMail, telegram } from "./builder-clients.server";

/**
 * Instagram и WhatsApp своего бота. `ready` — канал входит в тариф и аккаунт подключён; `on` —
 * там отвечает этот бот, а не магазин.
 */
function metaChannels(ctx: TenantContext) {
  const { settings, modules } = ctx.tenant;
  return (["instagram", "whatsapp"] as const).map((channel) => {
    const account = settings.zernio?.accounts?.find((a) => a.platform === channel && !a.expired);
    return {
      channel,
      inPlan: modules[channel],
      account: account ? (account.username ?? account.name ?? "") : null,
      on: settings.builder_channels?.includes(channel) ?? false,
    };
  });
}

/** Включить или выключить своего бота в Instagram или WhatsApp. Выключить можно всегда. */
export async function setBuilderChannel(ctx: TenantContext, channel: MetaChannel, on: boolean) {
  assertBuilderOn(ctx);
  if (on) {
    if (!ctx.tenant.settings.builder?.live_version || !ctx.tenant.telegramTokenEnc)
      throw new UserError(
        "err.builder.channelNotLive",
        "Сначала запустите бота, потом включайте каналы.",
      );
    const state = metaChannels(ctx).find((c) => c.channel === channel);
    if (!state?.inPlan || state.account === null)
      throw new UserError(
        "err.builder.channelNotReady",
        "Сначала подключите этот канал в настройках.",
      );
  }
  const rest = (ctx.tenant.settings.builder_channels ?? []).filter((c) => c !== channel);
  await patchTenantSettings(ctx.tenant.id, { builder_channels: on ? [...rest, channel] : rest });
}

export async function builderLinks(ctx: TenantContext) {
  assertBuilderOn(ctx);
  const { settings } = ctx.tenant;
  const version = settings.builder?.live_version;
  // Пример строим по запущенной версии: события черновика бот ещё не принимает.
  const spec = version ? await loadSpec(ctx, version) : null;
  const event = spec?.events?.[0];
  const base = `${env().APP_URL.replace(/\/$/, "")}/api/builder/${ctx.tenant.id}`;
  const cal = spec && bookingTables(spec).length ? calendarKey(ctx) : null;
  return {
    bot: settings.telegram?.username?.replace(/^@/, "") ?? null,
    hasKey: linkKey(ctx) !== null,
    inbound: base,
    event: event ? { code: event.code, fields: event.fields ?? [] } : null,
    live: Boolean(version),
    channels: metaChannels(ctx),
    calendar: cal && `${base}/calendar?key=${cal}`,
  };
}

export async function renewBuilderKey(ctx: TenantContext) {
  assertBuilderOn(ctx);
  return { key: await renewLinkKey(ctx) };
}

export async function postBotMail(ctx: TenantContext, id: string, channel: string) {
  const version = live(ctx);
  const mail = await readyMail(ctx, id);
  const { postToChannel } = await import("@/channels/telegram/builder/channel-post.server");
  return postToChannel(ctx, await telegram(ctx), version, mail, channel);
}
