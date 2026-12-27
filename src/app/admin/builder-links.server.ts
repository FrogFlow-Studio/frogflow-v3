import { env } from "@/config/env";
import { bookingTables } from "@/core/builder/calendar.server";
import { calendarKey, linkKey, renewLinkKey } from "@/core/builder/link-key.server";
import { loadSpec } from "@/core/builder/live.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { assertBuilderOn } from "./builder.server";
import { live, readyMail, telegram } from "./builder-clients.server";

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
