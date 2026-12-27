import type { Inbound } from "@/core/builder/engine";
import type { TelegramMessage, TelegramUpdate, TelegramUser } from "../types";

export interface PreCheckout {
  queryId: string;
  chatId: string;
  invoiceId: string;
  amount: number;
  currency: string;
  languageCode?: string;
}

/** Подпись нажатой кнопки: она есть в самом сообщении, под которым нажали. */
export function pressedLabel(u: TelegramUpdate): string | null {
  const q = u.callback_query;
  const rows = (q?.message as { reply_markup?: { inline_keyboard?: unknown } } | undefined)
    ?.reply_markup?.inline_keyboard;
  if (!Array.isArray(rows)) return null;
  const hit = (rows.flat() as Array<{ text?: unknown; callback_data?: unknown }>).find(
    (b) => b.callback_data === q?.data,
  );
  return typeof hit?.text === "string" ? hit.text : null;
}

export type ParsedUpdate =
  | { type: "event"; from: number; inbound: Inbound; callbackQueryId?: string }
  /** Telegram спрашивает, можно ли списать оплату: ответить за 10 секунд. */
  | { type: "pre_checkout"; query: PreCheckout }
  /** Команда в группе: бот отвечает кнопкой «Написать лично», разговор идёт в личке. */
  | {
      type: "group_command";
      chatId: number;
      messageId: number;
      from: number;
      mention?: string;
      languageCode?: string;
    }
  /** Кнопка под сообщением продавцу: может прийти и из группы продавцов. */
  | {
      type: "owner";
      from: number;
      data: string;
      callbackQueryId: string;
      chatId?: number;
      messageId?: number;
    };

/**
 * Метка клиента в конце записки продавцу. Берётся только последняя строка: текст клиента
 * тоже попадает в записку, и чужую метку он дописать не может.
 */
export const clientRef = (chat: string, test = false) => `[#${test ? "t" : "c"}:${chat}]`;
export const clientOf = (note: string | undefined, test = false) =>
  (test ? /\[#t:(\d{1,20})\]\s*$/ : /\[#c:(\d{1,20})\]\s*$/).exec(note ?? "")?.[1];

/** payload счёта Stars: по нему оплата находит наш счёт. */
export const invoicePayload = (id: string) => `inv:${id}`;
const invoiceIdOf = (payload: string) => /^inv:(\w{1,40})$/.exec(payload)?.[1];

const who = (f?: TelegramUser) => ({
  ...(f?.language_code ? { languageCode: f.language_code } : {}),
  ...(f?.first_name ? { userName: f.first_name.slice(0, 64) } : {}),
});

/**
 * Разбирает Update в событие движка. null — не для бота: группа, канал, служебное сообщение.
 * Боты конструктора разговаривают в личных чатах, там номер чата равен номеру человека.
 */
export function parseBuilderUpdate(u: TelegramUpdate): ParsedUpdate | null {
  const pq = u.pre_checkout_query;
  if (pq)
    return {
      type: "pre_checkout",
      query: {
        queryId: pq.id,
        chatId: String(pq.from.id),
        invoiceId: invoiceIdOf(pq.invoice_payload) ?? "",
        amount: pq.total_amount,
        currency: pq.currency,
        ...(pq.from.language_code ? { languageCode: pq.from.language_code } : {}),
      },
    };

  const q = u.callback_query;
  if (q) {
    if (!q.from || typeof q.data !== "string") return null;
    if (q.data.startsWith("own:"))
      return {
        type: "owner",
        from: q.from.id,
        data: q.data,
        callbackQueryId: q.id,
        ...(q.message?.chat ? { chatId: q.message.chat.id } : {}),
        ...(q.message?.message_id ? { messageId: q.message.message_id } : {}),
      };
    if (q.message?.chat?.id !== q.from.id) return null;
    return {
      type: "event",
      from: q.from.id,
      inbound: {
        kind: "callback",
        chatId: String(q.from.id),
        data: q.data,
        ...(q.message.message_id
          ? {
              message: {
                id: q.message.message_id,
                media: !!(q.message.photo ?? q.message.video ?? q.message.document),
              },
            }
          : {}),
        ...who(q.from),
      },
      callbackQueryId: q.id,
    };
  }

  const p = u.poll_answer;
  if (p) {
    if (!p.user) return null;
    return {
      type: "event",
      from: p.user.id,
      inbound: {
        kind: "poll",
        chatId: String(p.user.id),
        pollId: p.poll_id,
        options: p.option_ids,
        ...who(p.user),
      },
    };
  }

  const m = u.message;
  if (m?.from && (m.chat.type === "group" || m.chat.type === "supergroup")) {
    const cmd =
      typeof m.text === "string" ? /^\/[a-zA-Z0-9_]{1,32}(?:@(\w{1,64}))?/.exec(m.text) : null;
    if (!cmd || m.from.is_bot || m.message_id === undefined) return null;
    return {
      type: "group_command",
      chatId: m.chat.id,
      messageId: m.message_id,
      from: m.from.id,
      ...(cmd[1] ? { mention: cmd[1] } : {}),
      ...(m.from.language_code ? { languageCode: m.from.language_code } : {}),
    };
  }
  const back = m?.refunded_payment;
  // Звёзды вернулись мимо панели (или раньше, чем панель записала): журнал узнаёт об этом сам.
  if (m && back)
    return {
      type: "event",
      from: m.chat.id,
      inbound: {
        kind: "refund",
        chatId: String(m.chat.id),
        paymentId: back.telegram_payment_charge_id,
        provider: "stars",
        amount: back.total_amount,
        was: 0,
        by: "telegram",
      },
    };
  if (!m?.from || (m.chat.type !== undefined && m.chat.type !== "private")) return null;
  const inbound = parseMessage(m, m.from);
  return inbound && { type: "event", from: m.from.id, inbound };
}

function parseMessage(m: TelegramMessage, from: TelegramUser): Inbound | null {
  const base = { chatId: String(m.chat.id), ...who(from) };
  const sp = m.successful_payment;
  if (sp) {
    // Приходит от Telegram только после списания; повтор несёт тот же charge id.
    const invoiceId = invoiceIdOf(sp.invoice_payload);
    return {
      kind: "payment",
      ...base,
      paymentId: sp.telegram_payment_charge_id ?? "",
      amount: sp.total_amount,
      currency: sp.currency,
      provider: sp.currency === "XTR" ? "stars" : "telegram",
      ...(invoiceId ? { invoiceId } : {}),
    };
  }
  if (typeof m.text === "string") {
    const cmd = /^\/([a-zA-Z0-9_]{1,32})(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?(?:\s|$)/.exec(
      m.text,
    );
    return cmd
      ? {
          kind: "command",
          ...base,
          command: cmd[1]!.toLowerCase(),
          ...(cmd[2] ? { arg: cmd[2] } : {}),
        }
      : { kind: "text", ...base, text: m.text.slice(0, 4096) };
  }
  if (m.contact)
    // Чужой контакт из записной книжки тоже контакт, но собственный номер подтверждает user_id.
    return {
      kind: "contact",
      ...base,
      phone: m.contact.phone_number,
      own: m.contact.user_id === from.id,
    };
  if (m.location)
    return { kind: "location", ...base, lat: m.location.latitude, lng: m.location.longitude };
  if (m.web_app_data) return { kind: "web_app", ...base, data: m.web_app_data.data };
  const own = m.message_id === undefined ? {} : { messageId: m.message_id };
  const grouped = m.media_group_id ? { grouped: true } : {};
  const photo = m.photo?.at(-1);
  if (photo)
    return {
      kind: "file",
      ...base,
      ...own,
      file: { id: photo.file_id, kind: "photo", ...grouped },
    };
  if (m.document)
    return {
      kind: "file",
      ...base,
      ...own,
      file: { id: m.document.file_id, kind: "document", ...grouped },
    };
  for (const kind of ["voice", "video_note", "video", "audio"] as const) {
    const id = m[kind]?.file_id;
    if (id) return { kind: "file", ...base, ...own, file: { id, kind, ...grouped } };
    // Файл без номера переслать нельзя: пустой текст, и движок повторит, чего он ждёт.
    if (m[kind]) return { kind: "text", ...base, ...own, text: "" };
  }
  return null;
}
