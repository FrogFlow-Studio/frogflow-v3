import type { InFile, Inbound } from "@/core/builder/engine";
import type { ParsedZernioMessage } from "../message";
import { choiceOf, pickChoice, type Choices } from "./render";

const FILE_KIND: Record<string, InFile["kind"]> = {
  image: "photo",
  sticker: "photo",
  video: "video",
  audio: "voice",
  voice: "voice",
  file: "document",
  document: "document",
};

export const isStart = (text: string) => /^(start|старт)[.!]?$/i.test(text.trim());

/** Сообщение Instagram или WhatsApp как события движка. label — что клиент нажал, словами. */
export function metaEvents(
  m: Pick<
    ParsedZernioMessage,
    "text" | "postbackPayload" | "platform" | "senderName" | "senderUsername" | "senderPhone"
  >,
  chatId: string,
  shown: Choices | null,
  files: InFile[],
): Array<{ event: Inbound; label: string | null }> {
  const contact =
    m.platform === "instagram" ? m.senderUsername && `@${m.senderUsername}` : m.senderPhone;
  const userName = [m.senderName, contact].filter(Boolean).join(" ").slice(0, 64);
  const who = { chatId, ...(userName ? { userName } : {}) };
  const one = (event: Inbound, label: string | null = null) => [{ event, label }];

  const text = m.text.trim();
  const pressed = m.postbackPayload ? choiceOf(m.postbackPayload) : null;
  const choice = pressed ?? (text ? pickChoice(text, shown) : null);
  if (choice) {
    const label = choice.t || shown?.list.find((c) => c.d === choice.d)?.t || text || null;
    const poll = choice.d && /^poll:(\w{1,40}):(\d{1,2})$/.exec(choice.d);
    if (poll)
      return one({ kind: "poll", pollId: poll[1]!, options: [Number(poll[2])], ...who }, label);
    return choice.d === undefined
      ? one({ kind: "text", text: choice.t, ...who })
      : one({ kind: "callback", data: choice.d, ...who }, label);
  }
  // Кнопка прежнего магазина или приветствия: бот её не знает и начинает сначала.
  if (m.postbackPayload || isStart(text)) return one({ kind: "command", command: "start", ...who });
  const command = /^\/([a-z0-9_]{1,32})(?:\s+([A-Za-z0-9_-]{1,64}))?$/i.exec(text);
  if (command)
    return one({
      kind: "command",
      command: command[1]!.toLowerCase(),
      ...(command[2] ? { arg: command[2] } : {}),
      ...who,
    });
  const events = files.map((file) => ({
    event: { kind: "file" as const, file, ...who },
    label: null,
  }));
  return text || !files.length ? [...events, ...one({ kind: "text", text, ...who })] : events;
}

export const fileKind = (type: string, mime?: string): InFile["kind"] | null => {
  const m = mime?.toLowerCase() ?? "";
  if (m.startsWith("audio/")) return "voice";
  return FILE_KIND[type.toLowerCase()] ?? null;
};
