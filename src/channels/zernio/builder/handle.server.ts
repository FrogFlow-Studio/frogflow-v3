import { env } from "@/config/env";
import { userKey, type Customer } from "@/core/customers/customers";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { telegramApi } from "@/channels/telegram/api";
import { DEFAULT_PAUSED } from "@/channels/telegram/update/bot";
import { downloadAttachment, type ZernioTransport } from "../api.server";
import type { ParsedZernioMessage } from "../message";
import { keepFiles } from "./files.server";
import { metaEvents } from "./inbound";
import { shownChoices } from "./parts.server";
import { choiceOf, pickChoice } from "./render";

const telegram = (ctx: TenantContext) =>
  telegramApi(ctx.secrets.telegramToken(), env().TELEGRAM_API_BASE);

/** Клиент ответил на то, что показал бот: такое сообщение не ответ на призыв под рилсом. */
export const answersBot = (m: ParsedZernioMessage, customer: Customer): boolean =>
  Boolean(
    m.postbackPayload ? choiceOf(m.postbackPayload) : pickChoice(m.text, shownChoices(customer)),
  );

/** Сообщение клиента Instagram или WhatsApp «Своему боту». */
export async function handleMetaBuilder(
  ctx: TenantContext,
  m: ParsedZernioMessage,
  customer: Customer,
  version: number,
  transport: ZernioTransport,
): Promise<string> {
  if (ctx.tenant.status !== "active") {
    await transport.send(
      m.conversationId!,
      m.accountId!,
      ctx.tenant.pausedMessage?.trim() || DEFAULT_PAUSED,
      { platform: m.platform },
    );
    return "«Свой бот»: бот на паузе";
  }
  const files = await keepFiles(ctx, m, transport.download ?? downloadAttachment);
  const events = metaEvents(m, customer.userKey, shownChoices(customer), files);
  const { builderEvents } = await import("@/channels/telegram/builder/handle.server");
  await builderEvents(ctx, telegram(ctx), version, events, transport);
  return "«Свой бот» ответил";
}

/** Человек ответил клиенту в самом приложении: бот уступает разговор. */
export async function handleMetaSeller(
  ctx: TenantContext,
  m: ParsedZernioMessage,
  version: number,
): Promise<boolean> {
  // Эхо ответов бота приходит с другой пометкой или без неё: молчать из-за него нельзя.
  if (m.sentVia !== "human" || m.senderId === "unknown") return false;
  const { sellerWroteOutside } = await import("@/channels/telegram/builder/handle.server");
  return sellerWroteOutside(ctx, telegram(ctx), version, userKey(m.platform, m.senderId), m.text);
}
