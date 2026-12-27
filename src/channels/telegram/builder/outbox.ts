import type { AiAsk, AiReply } from "@/core/builder/ai/ask";
import { channelOf } from "@/core/builder/chat-id";
import type {
  Invoice,
  Outbox,
  OutButton,
  OutMessage,
  OwnerNote,
  ServiceCall,
  ServiceResult,
} from "@/core/builder/engine";
import { rejectedForSure, type TelegramApi, type TgResult } from "../api";
import { marksWithin, type Mark } from "@/core/builder/spec/markup";
import { buttonRows } from "@/core/builder/spec/buttons";
import { escapeHtml } from "../copy";
import { money } from "@/core/builder/engine/money";
import { clientRef, invoicePayload } from "./update";
import type { OwnerTexts } from "@/core/builder/engine/owner-texts";
import { QR_MEDIA } from "@/core/builder/engine/blocks/ticket";
import type { PayLink } from "@/core/builder/acquirers.server";
import type { Lang } from "@/core/builder/spec";
import { SYSTEM } from "@/core/builder/engine/i18n";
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

const billText = (inv: Invoice) =>
  inv.description && inv.description !== inv.title ? `${inv.title}\n${inv.description}` : inv.title;

/** Чем платить, когда касс несколько: «картой», «через Kaspi». */
const PAY_WAY = {
  robokassa: SYSTEM.payWayCard,
  prodamus: SYSTEM.payWayRussia,
  stripe: SYSTEM.payWayAbroad,
  crypto: SYSTEM.payWayCrypto,
};
export const payWay = (provider: PayLink["provider"], lang: Lang) =>
  provider === "kaspi_pay" ? "(Kaspi)" : PAY_WAY[provider][lang];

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
        ...(msg.request.more?.length ? [msg.request.more.map((text) => ({ text }))] : []),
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

const MEDIA_METHOD = {
  photo: "sendPhoto",
  video: "sendVideo",
  document: "sendDocument",
  voice: "sendVoice",
  video_note: "sendVideoNote",
  audio: "sendAudio",
  animation: "sendAnimation",
} as const;

/** Дольше этого «печатает…» за одно событие не показываем: вебхук Telegram ждёт ответа. */
const TYPING_BUDGET_S = 10;

/** Загруженный владельцем файл: ссылка для Telegram или сам файл, если по ссылке нельзя. */
export type OwnFile =
  { url: string } | { data: Blob; name: string } | { fileId: string } | { missing: true };
export interface OwnFiles {
  open(url: string, kind: keyof typeof MEDIA_METHOD, name?: string): Promise<OwnFile>;
  /** Telegram принял файл: дальше шлём по его номеру, не перекачивая. */
  sent(url: string, kind: keyof typeof MEDIA_METHOD, fileId: string): Promise<void>;
}

/** Номер файла в ответе Telegram; у фото это самый большой размер. */
function fileIdOf(result: unknown, kind: keyof typeof MEDIA_METHOD): string | null {
  const media = (result as Record<string, unknown> | null)?.[kind];
  const one = Array.isArray(media) ? media.at(-1) : media;
  const id = (one as { file_id?: unknown } | undefined)?.file_id;
  return typeof id === "string" ? id : null;
}

const captioned = (text: string, marks?: Mark[]) =>
  text ? { caption: text, ...(marks?.length ? { caption_entities: marks } : {}) } : {};

/**
 * Отправка ответов движка через Bot API. Оформление уходит через entities, а не HTML: тексты
 * пишут владелец бота и его клиенты. Повторов нет, 429 ждёт сам telegramApi.
 */
export function builderOutbox(opts: {
  api: TelegramApi;
  notify: Notify;
  /** Как ответить клиенту: строка в конце записки продавцу. */
  replyHint: string;
  /** Показать продавцам сообщение клиента как есть (голос, видео, фото с подписью). */
  forward: (chat: string, messageId: number) => Promise<unknown>;
  files?: OwnFiles;
  /** Проба черновика: ни настоящих счетов, ни приглашений, записки продавцу помечены. */
  test?: Pick<OwnerTexts, "testNote" | "testInvoice" | "testPay" | "testInvite">;
  sleep?: (ms: number) => Promise<unknown>;
  /** Ссылки на оплату через кассы владельца; нет — принимаются только Звёзды. */
  payLinks?: (inv: Invoice) => Promise<PayLink[]>;
  /** Запрос к чужому сервису; нет — бот никуда не ходит. */
  service?: (call: ServiceCall) => Promise<ServiceResult>;
  /** ИИ за счёт владельца; нет — ИИ закрыт. */
  ai?: (ask: AiAsk) => Promise<AiReply>;
}): Outbox {
  const sleep = opts.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  let typed = 0;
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
  function settled<T>(method: string, r: TgResult<T>): T | null {
    if (r.ok) return (r.result ?? {}) as T;
    if (!rejectedForSure(r) || r.error_code === 403) throw new TelegramSendError(method, r);
    return null;
  }

  type Sent = { message_id?: number };
  const idsOf = (...list: Array<Sent | null>) =>
    list.flatMap((m) => (typeof m?.message_id === "number" ? [m.message_id] : []));

  /** Один файл с подписью. null — файла нет или Telegram его точно не принял. */
  async function sendFile(
    chat_id: string,
    media: NonNullable<OutMessage["media"]>,
    extra: Record<string, unknown>,
  ): Promise<Sent | null> {
    const method = MEDIA_METHOD[media.kind];
    if (!media.url.startsWith("upload:"))
      return settled(
        method,
        await api.call<Sent>(method, { chat_id, [media.kind]: media.url, ...extra }),
      );
    const file = await opts.files?.open(media.url, media.kind, media.name);
    if (!file || "missing" in file) return null;
    let r: TgResult<Sent>;
    if ("data" in file) {
      if (!api.upload) return null;
      const fields = Object.fromEntries(
        Object.entries({ chat_id, ...extra }).map(([k, v]) => [
          k,
          typeof v === "object" ? JSON.stringify(v) : (v as string),
        ]),
      );
      r = (await api.upload(
        method,
        fields,
        { field: media.kind, name: file.name, data: file.data },
        { once: true },
      )) as TgResult<Sent>;
    } else
      r = await api.call<Sent>(method, {
        chat_id,
        [media.kind]: "url" in file ? file.url : file.fileId,
        ...extra,
      });
    const sent = settled(method, r);
    const id = sent && !("fileId" in file) ? fileIdOf(sent, media.kind) : null;
    if (id) await opts.files?.sent(media.url, media.kind, id);
    return sent;
  }

  /** Что подставить в альбом или правку: ссылка или номер файла. */
  async function mediaRef(url: string, kind: keyof typeof MEDIA_METHOD): Promise<string | null> {
    if (!url.startsWith("upload:")) return url;
    const file = await opts.files?.open(url, kind);
    if (!file || "missing" in file || "data" in file) return null;
    return "url" in file ? file.url : file.fileId;
  }

  /**
   * Правка нажатого сообщения. false — Telegram точно отказал (сообщение удалили), тогда шлём
   * новое. Обрыв и тайм-аут — неизвестно, дошла ли правка: второе сообщение не шлём.
   */
  async function edited(msg: OutMessage, reply_markup: unknown): Promise<boolean> {
    const { media, text } = msg;
    if (!msg.edit || msg.album || msg.mono || msg.poll || media?.url.startsWith(QR_MEDIA))
      return false;
    // Голос и кружок Telegram на место другого сообщения не ставит.
    if (media?.kind === "voice" || media?.kind === "video_note") return false;
    const ref = media ? await mediaRef(media.url, media.kind) : null;
    if (media && !ref) return false;
    const entities = msg.marks?.length ? msg.marks : undefined;
    if (text.length > (media ? CAPTION_LIMIT : TEXT_LIMIT)) return false;
    const [method, body] = media
      ? [
          "editMessageMedia",
          { media: { type: media.kind, media: ref, ...captioned(text, entities) } },
        ]
      : [
          "editMessageText",
          {
            text,
            ...(entities ? { entities } : {}),
            link_preview_options: { is_disabled: true },
          },
        ];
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

  async function send(msg: OutMessage): Promise<{ pollId?: string; ids?: number[] }> {
    if (msg.typing && typed + msg.typing <= TYPING_BUDGET_S) {
      typed += msg.typing;
      // Украшение: не вышло показать «печатает…» — сообщение всё равно уйдёт.
      await api.call("sendChatAction", { chat_id: msg.chatId, action: "typing" });
      await sleep(msg.typing * 1000);
    }
    const sent = await sendNow(msg);
    const first = sent.ids?.[0];
    if (msg.pin && first)
      await api.call("pinChatMessage", {
        chat_id: msg.chatId,
        message_id: first,
        disable_notification: true,
      });
    return sent;
  }

  async function sendNow(msg: OutMessage): Promise<{ pollId?: string; ids?: number[] }> {
    const chat_id = msg.chatId;
    const markup = markupOf(msg);
    const marks = msg.marks ?? [];
    if (await edited(msg, markup)) return { ids: [msg.edit!.id] };
    if (msg.place) {
      const { lat: latitude, lng: longitude, title, address } = msg.place;
      const named = title && address;
      return {
        ids: idsOf(
          await call<Sent>(named ? "sendVenue" : "sendLocation", {
            chat_id,
            latitude,
            longitude,
            ...(named ? { title, address } : {}),
            ...(markup ? { reply_markup: markup } : {}),
          }),
        ),
      };
    }
    if (msg.contact)
      return {
        ids: idsOf(
          await call<Sent>("sendContact", {
            chat_id,
            phone_number: msg.contact.phone,
            first_name: msg.contact.name,
            ...(markup ? { reply_markup: markup } : {}),
          }),
        ),
      };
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
    // У кружка подписи не бывает: текст идёт следом.
    const fits =
      msg.text.length <= CAPTION_LIMIT && !(msg.text && msg.media?.kind === "video_note");
    const ids: number[] = [];
    if (msg.album) {
      // У альбома не бывает кнопок: с ними текст идёт отдельным сообщением. Свои подписи у
      // кадров — тоже: подпись всего альбома Telegram берёт только с одной.
      const own = msg.album.some((m) => m.text);
      const caption = fits && !markup && !own ? captioned(msg.text, marks) : {};
      const media: Array<Record<string, unknown>> = [];
      for (const m of msg.album) {
        const ref = await mediaRef(m.url, m.kind);
        if (!ref) continue;
        media.push({
          type: m.kind,
          media: ref,
          ...(own
            ? captioned(
                (m.text ?? "").slice(0, CAPTION_LIMIT),
                marksWithin(m.marks ?? [], 0, CAPTION_LIMIT),
              )
            : media.length
              ? {}
              : caption),
        });
      }
      const ok =
        media.length > 1
          ? settled("sendMediaGroup", await api.call<Sent[]>("sendMediaGroup", { chat_id, media }))
          : null;
      if (Array.isArray(ok)) ids.push(...idsOf(...ok));
      if (ok && "caption" in caption) return { ids };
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
      const ok = await sendFile(chat_id, msg.media, {
        ...(fits ? captioned(msg.text, marks) : {}),
        ...(fits && markup ? { reply_markup: markup } : {}),
      });
      ids.push(...idsOf(ok));
      if (ok && fits) return { ids };
    }
    if (msg.mono) {
      // Таблица в сообщении: моноширинный блок через entities, без разметки HTML в тексте.
      const head = msg.text ? `${msg.text}\n\n` : "";
      const full = `${head}${msg.mono}${msg.after ? `\n\n${msg.after}` : ""}`;
      if (full.length <= TEXT_LIMIT) {
        const sent = await call<Sent>("sendMessage", {
          chat_id,
          text: full,
          entities: [{ type: "pre", offset: head.length, length: msg.mono.length }],
          link_preview_options: { is_disabled: true },
          ...(markup ? { reply_markup: markup } : {}),
        });
        return { ids: idsOf(sent) };
      }
    }
    // Слов не было: файл уже ушёл, пустое сообщение Telegram не примет. Клавиатуре под полем
    // ввода и кнопкам всё же нужно за что держаться.
    if (!msg.text && !msg.mono && !markup) return { ids };
    const plain =
      !msg.text && !msg.mono
        ? "👇"
        : msg.mono
          ? [msg.text, msg.mono, msg.after].filter(Boolean).join("\n\n")
          : msg.text;
    const parts = splitText(plain);
    let at = 0;
    for (const [i, text] of parts.entries()) {
      at = Math.max(plain.indexOf(text, at), 0);
      const entities = msg.mono ? [] : marksWithin(marks, at, text.length);
      at += text.length;
      const sent = await call<Sent>("sendMessage", {
        chat_id,
        text,
        ...(entities.length ? { entities } : {}),
        link_preview_options: { is_disabled: true },
        ...(i === parts.length - 1 && markup ? { reply_markup: markup } : {}),
      });
      ids.push(...idsOf(sent));
    }
    return { ids };
  }

  return {
    send,
    async erase(chatId, ids) {
      const r = await api.call("deleteMessages", { chat_id: chatId, message_ids: ids });
      // Клиент удалил сам или сообщению больше двух суток: повторять нечего.
      if (!r.ok && !rejectedForSure(r)) throw new TelegramSendError("deleteMessages", r);
    },
    async notifyOwner(note: OwnerNote) {
      if (note.chat && note.forward) await opts.forward(note.chat, note.forward);
      const media = note.forward ? undefined : note.media;
      const head = opts.test ? `${opts.test.testNote}\n${note.text}` : note.text;
      const text = note.chat
        ? `${head}\n\n${opts.replyHint} ${clientRef(note.chat, Boolean(opts.test))}`
        : head;
      const buttons = opts.test
        ? note.buttons?.map((b) => ({ ...b, data: b.data?.replace(/^own:/, "own:t:") }))
        : note.buttons;
      await opts.notify(escapeHtml(text), {
        kind:
          note.about === "chat"
            ? "question"
            : note.about === "trouble"
              ? "delivery_failure"
              : note.about === "money"
                ? "proof"
                : "new_order",
        ...(note.photos?.length
          ? { photos: note.photos }
          : media?.kind === "photo"
            ? { photos: [media.url] }
            : {}),
        ...(media?.kind === "document" ? { documents: [media.url] } : {}),
        ...(buttons?.length
          ? {
              replyMarkup: inline(buttons, 2) as {
                inline_keyboard: Array<Array<Record<string, string>>>;
              },
            }
          : {}),
      });
    },
    async askAi(ask) {
      if (!opts.ai) return { ok: false, why: "off" };
      // Ответ занимает секунды: «печатает…» показывает, что бот не завис. Не вышло — не беда.
      if (channelOf(ask.chatId) === "telegram")
        await api.call("sendChatAction", { chat_id: ask.chatId, action: "typing" }).catch(() => {});
      return opts.ai(ask);
    },
    callService: async (call) => (opts.service ? opts.service(call) : { ok: false, error: "off" }),
    async createInvite(channel, { name, expireAt }) {
      if (opts.test) return opts.test.testInvite;
      const r = await call<{ invite_link: string }>("createChatInviteLink", {
        chat_id: channel,
        name: name.slice(0, 32),
        member_limit: 1,
        ...(expireAt ? { expire_date: Math.floor(Date.parse(expireAt) / 1000) } : {}),
      });
      return r.invite_link;
    },
    async removeMember(channel, userId) {
      if (opts.test) return;
      // Бан и сразу разбан: человек выходит из канала, но может вернуться по новой ссылке.
      await call("banChatMember", { chat_id: channel, user_id: Number(userId) });
      await call("unbanChatMember", {
        chat_id: channel,
        user_id: Number(userId),
        only_if_banned: true,
      });
    },
    async isMember(channel, userId) {
      const r = await api.call<{ status?: string; is_member?: boolean }>("getChatMember", {
        chat_id: channel,
        user_id: Number(userId),
      });
      if (r.ok) {
        const { status, is_member } = r.result ?? {};
        if (status === "restricted") return is_member === true;
        return ["creator", "administrator", "member"].includes(status ?? "");
      }
      // Такого участника нет — это ответ; остальное (не админ, нет канала, обрыв) — неизвестно.
      return /user not found|participant_id_invalid|user_not_participant/i.test(r.description ?? "")
        ? false
        : null;
    },
    async answerJoin(channel, userId, approve) {
      if (opts.test) return;
      const method = approve ? "approveChatJoinRequest" : "declineChatJoinRequest";
      const r = await api.call(method, { chat_id: channel, user_id: Number(userId) });
      // Владелец успел принять заявку сам.
      if (!r.ok && !/already_participant|hide_requester_missing/i.test(r.description ?? ""))
        throw new TelegramSendError(method, r);
    },
    async sendInvoice(inv) {
      if (opts.test) {
        await call("sendMessage", {
          chat_id: inv.chatId,
          text: `${inv.title}\n${opts.test.testInvoice(money(inv.amount, inv.currency))}`,
          reply_markup: inline([
            { text: opts.test.testPay, data: `tpay:${inv.id}:${inv.amount}:${inv.currency}` },
          ]),
        });
        return;
      }
      const lang = inv.lang ?? "ru";
      const pay = SYSTEM.payButton[lang].replace("{sum}", money(inv.amount, inv.currency));
      if (inv.currency !== "XTR") {
        let links: PayLink[];
        try {
          if (!opts.payLinks) throw new Error(`Нет приёма оплаты в ${inv.currency}`);
          links = await opts.payLinks(inv);
        } catch (e) {
          await call("sendMessage", { chat_id: inv.chatId, text: SYSTEM.payFailed[lang] });
          throw e;
        }
        await call("sendMessage", {
          chat_id: inv.chatId,
          text: billText(inv),
          reply_markup: inline(
            links.map(({ provider, url }) => ({
              text: links.length > 1 ? `${pay} ${payWay(provider, lang)}` : pay,
              url,
            })),
          ),
        });
        return;
      }
      if (inv.monthly) {
        // sendInvoice подписку не умеет: только ссылка на счёт с периодом ровно 30 дней.
        const url = await call<string>("createInvoiceLink", {
          title: inv.title,
          description: inv.description,
          payload: invoicePayload(inv.id),
          currency: "XTR",
          prices: [{ label: inv.title, amount: inv.amount }],
          subscription_period: 30 * 24 * 60 * 60,
        });
        await call("sendMessage", {
          chat_id: inv.chatId,
          text: `${billText(inv)}\n\n${SYSTEM.payMonthly[lang]}`,
          reply_markup: inline([{ text: pay, url }]),
        });
        return;
      }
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
