import type { Outbox, OutButton, OutMessage, OwnerNote } from "@/core/builder/engine";
import { rejectedForSure, type TelegramApi, type TgResult } from "../api";
import { buttonRows } from "@/core/builder/spec/buttons";
import { escapeHtml } from "../copy";
import { clientRef, invoicePayload } from "./update";
import { QR_MEDIA } from "@/core/builder/engine/blocks/ticket";
import { qrPng } from "@/core/builder/qr.server";

const TEXT_LIMIT = 4096;
const CAPTION_LIMIT = 1024;

type InlineButton = Record<string, string | Record<string, string>>;

type Notify = (
  html: string,
  opts: {
    kind: string;
    photos?: string[];
    documents?: string[];
    replyMarkup?: { inline_keyboard: Array<Array<Record<string, string>>> };
  },
) => Promise<unknown>;

/** Telegram не принял или не ответил. Причину и метод видно в Sentry. */
export class TelegramSendError extends Error {
  constructor(
    readonly method: string,
    readonly result: TgResult,
  ) {
    super(`${method}: ${result.description ?? "отказ Telegram"}`);
  }
}

/** Делит длинный текст по строкам, а слишком длинную строку режет по пределу. */
export function splitText(text: string, limit = TEXT_LIMIT): string[] {
  const parts: string[] = [];
  let cur = "";
  for (const line of text.split("\n")) {
    const candidate = cur ? `${cur}\n${line}` : line;
    if (candidate.length <= limit) {
      cur = candidate;
      continue;
    }
    if (cur) parts.push(cur);
    let rest = line;
    while (rest.length > limit) {
      parts.push(rest.slice(0, limit));
      rest = rest.slice(limit);
    }
    cur = rest;
  }
  if (cur || !parts.length) parts.push(cur);
  return parts;
}

function inline(buttons: OutButton[], columns = 1) {
  const cell = (b: OutButton): InlineButton => ({
    text: b.text,
    ...(b.url
      ? { url: b.url }
      : b.app
        ? { web_app: { url: b.app } }
        : b.copy
          ? { copy_text: { text: b.copy } }
          : { callback_data: b.data ?? "noop" }),
    ...(b.style ? { style: b.style } : {}),
    ...(b.icon ? { icon_custom_emoji_id: b.icon } : {}),
  });
  return { inline_keyboard: buttonRows(buttons, columns).map((row) => row.map(cell)) };
}

/** Те же кнопки без эмодзи Premium; null — их и не было. */
function withoutIcons(markup: unknown) {
  if (typeof markup !== "object" || !markup || !("inline_keyboard" in markup)) return null;
  const rows = markup.inline_keyboard as InlineButton[][];
  if (!rows.flat().some((b) => b.icon_custom_emoji_id)) return null;
  return {
    inline_keyboard: rows.map((row) => row.map(({ icon_custom_emoji_id: _, ...b }) => b)),
  };
}

function markupOf(msg: OutMessage) {
  if (msg.buttons?.length) return inline(msg.buttons, msg.columns);
  if (msg.request)
    return {
      keyboard: [
        [
          {
            text: msg.request.text,
            ...(msg.request.kind === "contact"
              ? { request_contact: true }
              : msg.request.kind === "web_app"
                ? { web_app: { url: msg.request.url ?? "" } }
                : { request_location: true }),
          },
        ],
      ],
      resize_keyboard: true,
      one_time_keyboard: true,
    };
  if (msg.menu)
    return {
      keyboard: msg.menu.rows.map((row) => row.map((text) => ({ text }))),
      resize_keyboard: true,
      is_persistent: true,
      ...(msg.menu.hint ? { input_field_placeholder: msg.menu.hint } : {}),
    };
  if (msg.removeKeyboard) return { remove_keyboard: true };
  return undefined;
}

const MEDIA_METHOD = { photo: "sendPhoto", video: "sendVideo", document: "sendDocument" } as const;

/**
 * Отправка ответов движка через Bot API. Тексты уходят без разметки: их пишут владелец бота
 * и его клиенты. Повторов нет, 429 ждёт сам telegramApi.
 */
export function builderOutbox(opts: {
  api: TelegramApi;
  notify: Notify;
  /** Как ответить клиенту: строка в конце записки продавцу. */
  replyHint: string;
  /** Показать продавцам сообщение клиента как есть (голос, видео, фото с подписью). */
  forward: (chat: string, messageId: number) => Promise<unknown>;
}): Outbox {
  /**
   * Эмодзи на кнопке требует Premium у владельца бота. Telegram точно отказал — то же самое
   * сообщение без эмодзи: клиент не должен остаться без ответа из-за украшения.
   */
  const api: TelegramApi = {
    ...opts.api,
    call: async <T>(method: string, payload?: unknown) => {
      const r = await opts.api.call<T>(method, payload);
      const params = payload as Record<string, unknown> | undefined;
      const bare = r.error_code === 400 && withoutIcons(params?.reply_markup);
      return bare ? opts.api.call<T>(method, { ...params, reply_markup: bare }) : r;
    },
  };
  async function call<T>(method: string, params: Record<string, unknown>): Promise<T> {
    const r = await api.call<T>(method, params);
    if (!r.ok) throw new TelegramSendError(method, r);
    return r.result as T;
  }

  /** Фото или альбом. Telegram точно отказал (битая ссылка) — текст с кнопками всё равно уйдёт. */
  async function tryMedia(method: string, params: Record<string, unknown>): Promise<boolean> {
    const r = await api.call(method, params);
    if (r.ok) return true;
    if (!rejectedForSure(r) || r.error_code === 403) throw new TelegramSendError(method, r);
    return false;
  }

  /**
   * Правка нажатого сообщения. false — Telegram точно отказал (сообщение удалили), тогда шлём
   * новое. Обрыв и тайм-аут — неизвестно, дошла ли правка: второе сообщение не шлём.
   */
  async function edited(msg: OutMessage, reply_markup: unknown): Promise<boolean> {
    const { media, text } = msg;
    if (!msg.edit || msg.album || msg.mono || msg.poll || media?.url.startsWith(QR_MEDIA))
      return false;
    if (text.length > (media ? CAPTION_LIMIT : TEXT_LIMIT)) return false;
    const [method, body] = media
      ? ["editMessageMedia", { media: { type: media.kind, media: media.url, caption: text } }]
      : ["editMessageText", { text, link_preview_options: { is_disabled: true } }];
    const r = await api.call(method as string, {
      chat_id: msg.chatId,
      message_id: msg.edit.id,
      ...(body as object),
      ...(reply_markup ? { reply_markup } : {}),
    });
    // Клиент нажал ту же кнопку ещё раз: на экране уже то, что нужно.
    if (r.ok || /message is not modified/i.test(r.description ?? "")) return true;
    if (!rejectedForSure(r) || r.error_code === 403)
      throw new TelegramSendError(method as string, r);
    return false;
  }

  async function send(msg: OutMessage): Promise<{ pollId?: string }> {
    const chat_id = msg.chatId;
    const markup = markupOf(msg);
    if (await edited(msg, markup)) return {};
    if (msg.poll) {
      const { options, correct, explanation } = msg.poll;
      const sent = await call<{ poll?: { id?: string } }>("sendPoll", {
        chat_id,
        question: msg.text.slice(0, 300),
        options: options.map((text) => ({ text: text.slice(0, 100) })),
        // Анонимный опрос не сообщает, кто ответил; переголосовать нельзя: ответ уже учтён.
        is_anonymous: false,
        allows_revoting: false,
        type: correct === undefined ? "regular" : "quiz",
        ...(correct === undefined ? {} : { correct_option_ids: [correct] }),
        ...(correct !== undefined && explanation ? { explanation: explanation.slice(0, 200) } : {}),
      });
      return sent.poll?.id ? { pollId: sent.poll.id } : {};
    }
    const fits = msg.text.length <= CAPTION_LIMIT;
    if (msg.album) {
      // У альбома не бывает кнопок: с ними текст идёт отдельным сообщением.
      const caption = fits && !markup && msg.text ? { caption: msg.text } : {};
      const ok = await tryMedia("sendMediaGroup", {
        chat_id,
        media: msg.album.map((m, i) => ({
          type: m.kind,
          media: m.url,
          ...(i === 0 ? caption : {}),
        })),
      });
      if (ok && caption.caption) return {};
    } else if (msg.media?.url.startsWith(QR_MEDIA)) {
      // QR билета: рисуем сами и шлём файлом, код билета не уходит ни в какую ссылку.
      // Одна попытка: билет мог дойти, и второй экземпляр хуже тишины.
      if (api.upload) {
        const png = qrPng(msg.media.url.slice(QR_MEDIA.length));
        const r = await api.upload(
          "sendPhoto",
          {
            chat_id,
            ...(fits && msg.text ? { caption: msg.text } : {}),
            ...(fits && markup ? { reply_markup: JSON.stringify(markup) } : {}),
          },
          {
            field: "photo",
            name: "ticket.png",
            data: new Blob([new Uint8Array(png)], { type: "image/png" }),
          },
          { once: true },
        );
        if (!r.ok && (!rejectedForSure(r) || r.error_code === 403))
          throw new TelegramSendError("sendPhoto", r);
        if (r.ok && fits) return {};
      }
    } else if (msg.media) {
      const ok = await tryMedia(MEDIA_METHOD[msg.media.kind], {
        chat_id,
        [msg.media.kind]: msg.media.url,
        ...(fits && msg.text ? { caption: msg.text } : {}),
        ...(fits && markup ? { reply_markup: markup } : {}),
      });
      if (ok && fits) return {};
    }
    if (msg.mono) {
      // Таблица в сообщении: моноширинный блок через entities, без разметки HTML в тексте.
      const head = msg.text ? `${msg.text}\n\n` : "";
      const full = `${head}${msg.mono}${msg.after ? `\n\n${msg.after}` : ""}`;
      if (full.length <= TEXT_LIMIT) {
        await call("sendMessage", {
          chat_id,
          text: full,
          entities: [{ type: "pre", offset: head.length, length: msg.mono.length }],
          link_preview_options: { is_disabled: true },
          ...(markup ? { reply_markup: markup } : {}),
        });
        return {};
      }
    }
    const plain = msg.mono
      ? [msg.text, msg.mono, msg.after].filter(Boolean).join("\n\n")
      : msg.text;
    const parts = splitText(plain);
    for (const [i, text] of parts.entries())
      await call("sendMessage", {
        chat_id,
        text,
        link_preview_options: { is_disabled: true },
        ...(i === parts.length - 1 && markup ? { reply_markup: markup } : {}),
      });
    return {};
  }

  return {
    send,
    async notifyOwner(note: OwnerNote) {
      if (note.chat && note.forward) await opts.forward(note.chat, note.forward);
      const media = note.forward ? undefined : note.media;
      const text = note.chat
        ? `${note.text}\n\n${opts.replyHint} ${clientRef(note.chat)}`
        : note.text;
      await opts.notify(escapeHtml(text), {
        kind:
          note.about === "chat"
            ? "question"
            : note.about === "trouble"
              ? "delivery_failure"
              : note.about === "money"
                ? "proof"
                : "new_order",
        ...(media?.kind === "photo" ? { photos: [media.url] } : {}),
        ...(media?.kind === "document" ? { documents: [media.url] } : {}),
        ...(note.buttons?.length
          ? {
              replyMarkup: inline(note.buttons, 2) as {
                inline_keyboard: Array<Array<Record<string, string>>>;
              },
            }
          : {}),
      });
    },
    async createInvite(channel, { name, expireAt }) {
      const r = await call<{ invite_link: string }>("createChatInviteLink", {
        chat_id: channel,
        name: name.slice(0, 32),
        member_limit: 1,
        ...(expireAt ? { expire_date: Math.floor(Date.parse(expireAt) / 1000) } : {}),
      });
      return r.invite_link;
    },
    async removeMember(channel, userId) {
      // Бан и сразу разбан: человек выходит из канала, но может вернуться по новой ссылке.
      await call("banChatMember", { chat_id: channel, user_id: Number(userId) });
      await call("unbanChatMember", {
        chat_id: channel,
        user_id: Number(userId),
        only_if_banned: true,
      });
    },
    async sendInvoice(inv) {
      if (inv.currency !== "XTR") throw new Error(`Нет приёма оплаты в ${inv.currency}`);
      await call("sendInvoice", {
        chat_id: inv.chatId,
        title: inv.title,
        description: inv.description,
        payload: invoicePayload(inv.id),
        currency: "XTR",
        prices: [{ label: inv.title, amount: inv.amount }],
      });
    },
  };
}
