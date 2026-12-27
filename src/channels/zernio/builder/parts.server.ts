import type { BotStore, Invoice, Outbox } from "@/core/builder/engine";
import type { PayLink } from "@/core/builder/acquirers.server";
import { channelOf } from "@/core/builder/chat-id";
import { SYSTEM } from "@/core/builder/engine/i18n";
import type { Lang } from "@/core/builder/spec";
import { claimStateSection, getCustomer, type Customer } from "@/core/customers/customers";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { payWay } from "@/channels/telegram/builder/outbox";
import { reportError } from "@/lib/errors";
import { liveTransport, type ZernioTransport } from "../api.server";
import { qrLink, signedUpload } from "./files.server";
import { OnlyTelegram } from "./only-telegram";
import { metaOutbox } from "./outbox";
import type { Choice, Choices } from "./render";

/** Что клиенту предложено последним: раздел builder в его состоянии. */
export function shownChoices(customer: Customer): Choices | null {
  const v = (customer.state as Record<string, unknown>).builder as
    { n?: unknown; list?: unknown } | undefined;
  return Array.isArray(v?.list) ? { n: v.n === true, list: v.list as Choice[] } : null;
}

/** Ответы бота клиентам Instagram и WhatsApp; остальным и продавцу — по-прежнему в Telegram. */
export function metaParts(
  ctx: TenantContext,
  opts: {
    store: BotStore;
    payLinks: (inv: Invoice) => Promise<PayLink[]>;
    transport?: ZernioTransport;
    /** Бот отвечает на сообщение: прежние варианты больше не в силе. Напоминание их не трогает. */
    answering?: boolean;
  },
) {
  const customers = new Map<string, Promise<Customer | null>>();
  const customer = (chat: string) => {
    if (!customers.has(chat)) customers.set(chat, getCustomer(ctx, chat));
    return customers.get(chat)!;
  };
  const shown = new Map<string, Choices | null>();
  const username = ctx.tenant.settings.telegram?.username?.replace(/^@/, "");
  const out = metaOutbox({
    dest: async (chat) => {
      const platform = channelOf(chat);
      const c = await customer(chat);
      return platform !== "telegram" && c?.zernioConversationId && c.zernioAccountId
        ? { platform, conversationId: c.zernioConversationId, accountId: c.zernioAccountId }
        : null;
    },
    send: (...a) => (opts.transport ?? liveTransport).send(...a),
    fileLink: (url) => signedUpload(ctx, url),
    qrLink: (text) => qrLink(ctx, text),
    lang: async (chat) => {
      const lang =
        (await opts.store.getConversation(chat))?.lang ??
        ctx.tenant.settings.default_locale ??
        "ru";
      return Object.hasOwn(SYSTEM.chooseList, lang) ? (lang as Lang) : "ru";
    },
    payLinks: opts.payLinks,
    payWay,
    ...(username ? { botUsername: username } : {}),
    remember: (chat, choices) => {
      if (choices) shown.set(chat, choices);
      else if (opts.answering && !shown.has(chat)) shown.set(chat, null);
    },
  });
  const isMeta = (chat: string) => channelOf(chat) !== "telegram";

  return {
    route: (telegram: Outbox): Outbox => ({
      ...telegram,
      send: (msg) => (isMeta(msg.chatId) ? out.send(msg) : telegram.send(msg)),
      sendInvoice: (inv) => (isMeta(inv.chatId) ? out.sendInvoice(inv) : telegram.sendInvoice(inv)),
      removeMember: async (channel, user) => {
        if (isMeta(user)) throw new OnlyTelegram("Участник канала не из Telegram");
        return telegram.removeMember(channel, user);
      },
    }),
    async flush(): Promise<void> {
      const all = [...shown];
      shown.clear();
      for (const [chat, choices] of all)
        try {
          const c = await customer(chat);
          if (c)
            await claimStateSection(ctx, c, "builder", (now) =>
              choices ? { n: choices.n, list: choices.list } : now.list ? {} : null,
            );
        } catch (e) {
          // Ответ уже ушёл. Кнопки работают и так, пропадут только набранные номера.
          await reportError(e, { where: "builder.meta.choices", botId: ctx.tenant.id });
        }
    },
  };
}
