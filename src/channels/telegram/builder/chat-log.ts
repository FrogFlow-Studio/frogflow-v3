import { logChat, type ChatLine } from "@/core/builder/clients.server";
import type { Inbound, Outbox, OutMessage } from "@/core/builder/engine";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { reportError } from "@/lib/errors";

/**
 * Переписка для админки: что клиент написал и что ему ушло. Пишется одним запросом в конце
 * события. Сбой записи клиента не задевает, ему уже ответили.
 */
export function chatRecorder(ctx: TenantContext) {
  const lines = new Map<string, ChatLine[]>();
  const add = (chat: string, line: ChatLine) => lines.set(chat, [...(lines.get(chat) ?? []), line]);
  return {
    add,
    /** Тот же исходящий канал, но каждое ушедшее сообщение остаётся в переписке. */
    wrap(outbox: Outbox): Outbox {
      return {
        ...outbox,
        send: async (msg) => {
          const sent = await outbox.send(msg);
          add(msg.chatId, lineOf(msg, "bot"));
          return sent;
        },
        sendInvoice: async (inv) => {
          await outbox.sendInvoice(inv);
          add(inv.chatId, { from: "bot", text: inv.title });
        },
      };
    },
    async flush(): Promise<void> {
      const all = [...lines];
      lines.clear();
      for (const [chat, list] of all)
        try {
          await logChat(ctx, chat, list);
        } catch (e) {
          await reportError(e, { where: "builder.chatLog", botId: ctx.tenant.id });
        }
    },
  };
}

export function lineOf(msg: OutMessage, from: ChatLine["from"]): ChatLine {
  const text = [
    msg.text,
    msg.mono,
    msg.after,
    msg.place && [msg.place.title, msg.place.address].filter(Boolean).join(", "),
    msg.contact && `${msg.contact.name} ${msg.contact.phone}`,
    msg.poll?.options.map((o) => `• ${o}`).join("\n"),
  ]
    .filter(Boolean)
    .join("\n");
  const kind =
    msg.media?.kind ?? (msg.album ? "photo" : msg.place ? "location" : msg.contact && "contact");
  return {
    from,
    text,
    ...(msg.buttons?.length ? { buttons: msg.buttons.map((b) => b.text).join("\n") } : {}),
    ...(kind ? { kind } : {}),
  };
}

/** Что сделал клиент, словами. null — не его действие: время, оплата, служебное. */
export function clientLine(e: Inbound, pressed: string | null): ChatLine | null {
  switch (e.kind) {
    case "text":
      return e.text ? { from: "client", text: e.text } : null;
    case "command":
      return { from: "client", text: `/${e.command}` };
    case "callback":
      return pressed ? { from: "client", text: pressed, kind: "button" } : null;
    case "contact":
      return { from: "client", text: e.phone, kind: "contact" };
    case "location":
      return {
        from: "client",
        text: `https://maps.google.com/?q=${e.lat},${e.lng}`,
        kind: "location",
      };
    case "file":
      return { from: "client", text: "", kind: e.file.kind, file: e.file.id };
    default:
      return null;
  }
}
