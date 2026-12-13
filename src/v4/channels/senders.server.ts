import { rejectedForSure, type TelegramApi, type TgResult } from "@/channels/telegram/api";
import { editInboxMessage, sendInboxMessage, type SendResult } from "@/channels/zernio/api.server";
import { classifyZernioFailure } from "@/channels/zernio/errors";
import type { SendOutcome } from "../core/cases/cases";
import type { BuyerSender } from "../jobs/deliver";
import type { NotifyTarget } from "../jobs/notify";
import type { ZernioAccountSnapshot } from "@/core/tenant/types";
import type { SellerLang } from "../screens/screens";
import { afterEdit } from "./card";
import { telegramButton, zernioButton, type Outbound } from "./reply";

/**
 * Настоящие отправители v4 поверх клиентов v3 (Telegram Bot API, Zernio).
 * Итог — одно из трёх: sent; failed — канал ответил и точно не принял;
 * unknown — обрыв, тайм-аут, 5xx: могло дойти, поэтому не повторяем и не
 * дублируем другим способом (CLAUDE.md). Ошибки Zernio разбирает только
 * src/channels/zernio/errors.ts.
 */

export function telegramOutcome(r: TgResult): SendOutcome {
  if (r.ok) return "sent";
  return rejectedForSure(r) ? "failed" : "unknown";
}

/**
 * Кнопки рядами: по две, длинная подпись — одна в ряду. Все в одной строке
 * Telegram обрезает подписи уже при четырёх кнопках.
 */
export function keyboardRows<T>(buttons: readonly T[], label: (b: T) => string): T[][] {
  const rows: T[][] = [];
  for (const b of buttons) {
    const last = rows.at(-1);
    const long = label(b).length > 18;
    if (last && last.length === 1 && !long && label(last[0]!).length <= 18) last.push(b);
    else rows.push([b]);
  }
  return rows;
}

function keyboardOf(message: Pick<Outbound, "buttons">) {
  if (!message.buttons.length) return undefined;
  return {
    inline_keyboard: keyboardRows(message.buttons, (b) => b.label).map((row) =>
      row.map(telegramButton),
    ),
  };
}

function messageIdOf(r: TgResult): string | null {
  const id = (r.result as { message_id?: number } | undefined)?.message_id;
  return typeof id === "number" ? String(id) : null;
}

/**
 * Карточка в Telegram: фото и подпись, либо правка того же сообщения.
 * Правку отвергли — новое сообщение. Обрыв и 5xx вторым сообщением не закрываем.
 * Номер сообщения нужен, чтобы следующий ход правил ту же карточку.
 */
export async function postTelegramCard(
  api: TelegramApi,
  message: Outbound,
): Promise<{ outcome: SendOutcome; messageId: string | null }> {
  const keys = keyboardOf(message);
  const fresh = async (): Promise<{ outcome: SendOutcome; messageId: string | null }> => {
    const sent = message.photoUrl
      ? await api.call("sendPhoto", {
          chat_id: message.chatId,
          photo: message.photoUrl,
          caption: message.text,
          ...(keys ? { reply_markup: keys } : {}),
        })
      : await api.call("sendMessage", {
          chat_id: message.chatId,
          text: message.text,
          ...(keys ? { reply_markup: keys } : {}),
          link_preview_options: { is_disabled: true },
        });
    let outcome = telegramOutcome(sent);
    // Фото Telegram точно не принял (битая ссылка, не картинка) — та же карточка
    // текстом. Только при «failed»: «unknown» могло дойти, его не дублируем.
    if (message.photoUrl && outcome === "failed") {
      const text = await api.call("sendMessage", {
        chat_id: message.chatId,
        text: message.text,
        ...(keys ? { reply_markup: keys } : {}),
        link_preview_options: { is_disabled: true },
      });
      outcome = telegramOutcome(text);
      return { outcome, messageId: outcome === "sent" ? messageIdOf(text) : null };
    }
    return { outcome, messageId: outcome === "sent" ? messageIdOf(sent) : null };
  };
  if (!message.editMessageId) return fresh();
  const editedRaw = await api.call(message.photoUrl ? "editMessageCaption" : "editMessageText", {
    chat_id: message.chatId,
    message_id: message.editMessageId,
    ...(message.photoUrl ? { caption: message.text } : { text: message.text }),
    ...(keys ? { reply_markup: keys } : {}),
    ...(!message.photoUrl ? { link_preview_options: { is_disabled: true } } : {}),
  });
  const edited = telegramOutcome(editedRaw);
  if (afterEdit(edited) === "keep")
    return {
      outcome: edited,
      messageId: edited === "failed" ? null : message.editMessageId,
    };
  return fresh();
}

export async function sendTelegramCard(api: TelegramApi, message: Outbound): Promise<SendOutcome> {
  return (await postTelegramCard(api, message)).outcome;
}

export function zernioOutcome(r: SendResult): SendOutcome {
  if (r.ok) return "sent";
  // Без failure — до запроса не дошло (Zernio не подключён): точно не ушло.
  if (!r.failure) return "failed";
  return classifyZernioFailure(r.failure) === "ambiguous" ? "unknown" : "failed";
}

export type SendInbox = typeof sendInboxMessage;

/** Сколько аккаунтов площадки пробуем, когда аккаунт покупателя не записан. */
export const MAX_ACCOUNT_GUESS = 3;

/**
 * Отказ Zernio без кода Meta (400/403/404): переписка не этого аккаунта.
 * Только тогда пробуем следующий аккаунт: лимит, окно 24 часа, недоступный
 * получатель и «могло дойти» на другом аккаунте не изменятся.
 */
function wrongAccount(r: SendResult): boolean {
  const f = r.ok ? null : r.failure;
  return (
    !!f &&
    f.platformCode === undefined &&
    f.status !== null &&
    [400, 403, 404].includes(f.status) &&
    classifyZernioFailure(f) === "permanent"
  );
}

/**
 * Через какие аккаунты писать в переписку: записанный у покупателя; иначе
 * единственный на площадке; иначе до MAX_ACCOUNT_GUESS действующих (5.11 —
 * у магазина два Instagram, а покупатель перенесён из v3 без аккаунта).
 */
export function accountsFor(
  recorded: string | null,
  sole: string | null | undefined,
  all: readonly string[] | undefined,
): { ids: string[]; guessed: boolean } {
  if (recorded) return { ids: [recorded], guessed: false };
  if (sole) return { ids: [sole], guessed: true };
  return { ids: [...new Set(all ?? [])].slice(0, MAX_ACCOUNT_GUESS), guessed: true };
}

/**
 * Пробует аккаунты по очереди: следующий — только при отказе «не тот аккаунт»
 * (wrongAccount); «могло дойти» не повторяет. Удачный угаданный аккаунт
 * запоминается у покупателя (remember), чтобы дальше писать сразу через него.
 */
export async function sendThroughAccounts<T extends { outcome: SendOutcome }>(
  pick: { ids: string[]; guessed: boolean },
  attempt: (accountId: string) => Promise<{ result: T; raw: SendResult | null }>,
  remember?: (accountId: string) => Promise<unknown>,
): Promise<T | null> {
  let last: T | null = null;
  for (const id of pick.ids) {
    const { result, raw } = await attempt(id);
    last = result;
    if (result.outcome === "sent" && pick.guessed && remember)
      await remember(id).catch(() => undefined); // не записали — в следующий раз угадаем снова
    if (result.outcome !== "failed" || !pick.guessed || !raw || !wrongAccount(raw)) return result;
  }
  return last;
}

/**
 * Отправитель покупателю: Telegram — ботом магазина, Instagram и WhatsApp —
 * через Zernio, с того аккаунта магазина, куда покупатель писал; если он не
 * записан — с единственного аккаунта площадки, а при нескольких — по очереди
 * (sendThroughAccounts), удачный запоминается.
 */
export function v4BuyerSender(deps: {
  telegram: TelegramApi | null;
  /** Единственный аккаунт магазина на площадке; null — нет или их несколько. */
  zernioAccount: { instagram?: string | null; whatsapp?: string | null };
  /** Все действующие аккаунты площадки — когда единственного нет. */
  zernioAccounts?: { instagram?: readonly string[]; whatsapp?: readonly string[] };
  /** Запомнить аккаунт покупателя (v4.remember_conversation). */
  remember?: (
    channel: "instagram" | "whatsapp",
    externalId: string,
    accountId: string,
  ) => Promise<unknown>;
  sendInbox?: SendInbox;
}): BuyerSender {
  const sendInbox = deps.sendInbox ?? sendInboxMessage;
  return async (channel, to, text, _signal, buttons = [], photoUrl) => {
    const keys = buttons.map((b) => ({ label: b.label, data: b.data }));
    if (channel === "telegram") {
      if (!deps.telegram) return "failed";
      const markup = keyboardOf({ buttons: keys });
      if (photoUrl) {
        const withPhoto = telegramOutcome(
          await deps.telegram.call("sendPhoto", {
            chat_id: to.externalId,
            photo: photoUrl,
            caption: text,
            ...(markup ? { reply_markup: markup } : {}),
          }),
        );
        // Фото точно не принято (битая картинка) — шлём текст; «могло дойти» не повторяем.
        if (withPhoto !== "failed") return withPhoto;
      }
      return telegramOutcome(
        await deps.telegram.call("sendMessage", {
          chat_id: to.externalId,
          text,
          ...(markup ? { reply_markup: markup } : {}),
          link_preview_options: { is_disabled: true },
        }),
      );
    }
    const conversationId = to.conversationId;
    const pick = accountsFor(
      to.accountId,
      deps.zernioAccount[channel],
      deps.zernioAccounts?.[channel],
    );
    // Без аккаунта или переписки писать некуда — это «не отправлено», не «могло дойти».
    if (!pick.ids.length || !conversationId) return "failed";
    const done = await sendThroughAccounts(
      pick,
      async (account) => {
        const raw = await sendInbox(conversationId, account, text, {
          platform: channel,
          idempotencyScope: "v4",
          ...(photoUrl ? { attachmentUrl: photoUrl, attachmentType: "image" as const } : {}),
          ...(keys.length ? { buttons: keys.slice(0, 3).map(zernioButton) } : {}),
        });
        return { result: { outcome: zernioOutcome(raw) }, raw };
      },
      deps.remember ? (account) => deps.remember!(channel, to.externalId, account) : undefined,
    );
    return done?.outcome ?? "failed";
  };
}

/** Все действующие аккаунты магазина на площадке (снимок settings.zernio). */
export function zernioAccountsOf(
  zernio: { account_ids?: string[]; accounts?: ZernioAccountSnapshot[] } | undefined,
  platform: "instagram" | "whatsapp",
): string[] {
  const own = new Set(zernio?.account_ids ?? []);
  return (zernio?.accounts ?? [])
    .filter((a) => a.platform === platform && !a.expired && own.has(a.id))
    .map((a) => a.id);
}

/** Единственный действующий аккаунт магазина на площадке (снимок settings.zernio). */
export function soleZernioAccount(
  zernio: { account_ids?: string[]; accounts?: ZernioAccountSnapshot[] } | undefined,
  platform: "instagram" | "whatsapp",
): string | null {
  const ids = zernioAccountsOf(zernio, platform);
  return ids.length === 1 ? ids[0]! : null;
}

/**
 * Адресат уведомлений продавца в Telegram: каждому из чатов магазина
 * (admin_chat_id и владелец, core/notify/recipients) по сообщению. Дошло
 * хоть одному — sent; всем точно отказано — failed; иначе — unknown.
 */
export function v4SellerTarget(deps: {
  telegram: TelegramApi | null;
  chatIds: readonly string[];
  lang: SellerLang;
}): NotifyTarget | null {
  const ids = [...new Set(deps.chatIds)].filter(Boolean);
  const telegram = deps.telegram;
  if (!telegram || !ids.length) return null;
  return {
    lang: deps.lang,
    send: async (text) => {
      const outcomes: SendOutcome[] = [];
      for (const id of ids)
        outcomes.push(
          telegramOutcome(
            await telegram.call("sendMessage", {
              chat_id: id,
              text,
              link_preview_options: { is_disabled: true },
            }),
          ),
        );
      if (outcomes.includes("sent")) return "sent";
      return outcomes.every((o) => o === "failed") ? "failed" : "unknown";
    },
  };
}

/**
 * Карточка в Instagram или WhatsApp через Zernio: текст, фото и до трёх кнопок.
 * Id из ответа (`data.messageId`) возвращается, чтобы карточка статуса правила
 * то же сообщение. Правку канал отверг (у Instagram и WhatsApp это 400) —
 * сами второе сообщение не шлём: это делает postCard, ровно одно.
 * Ответа без id — новое сообщение, пачки нет.
 */
export async function postZernioCard(
  to: { conversationId: string; accountId: string; channel: "instagram" | "whatsapp" },
  message: Pick<Outbound, "text" | "buttons" | "photoUrl" | "editMessageId">,
  sendInbox: SendInbox = sendInboxMessage,
): Promise<{ outcome: SendOutcome; messageId: string | null }> {
  if (message.editMessageId) {
    const edited = await editInboxMessage(
      to.conversationId,
      message.editMessageId,
      to.accountId,
      message.text,
      to.channel,
    );
    const outcome = zernioOutcome(edited);
    if (outcome !== "failed")
      return { outcome, messageId: outcome === "sent" ? message.editMessageId : null };
    return { outcome: "failed", messageId: null };
  }
  const sent = await sendInbox(to.conversationId, to.accountId, message.text, {
    platform: to.channel,
    idempotencyScope: "v4",
    ...(message.photoUrl
      ? { attachmentUrl: message.photoUrl, attachmentType: "image" as const }
      : {}),
    buttons: message.buttons
      .filter((b) => !b.webAppUrl)
      .slice(0, 3)
      .map(zernioButton),
  });
  return { outcome: zernioOutcome(sent), messageId: sent.ok ? (sent.messageId ?? null) : null };
}

/**
 * Кружок товара (139) под карточкой Telegram. Telegram не принимает кружок
 * ссылкой: есть file_id — шлём его; нет — загружаем файл один раз (без повтора:
 * мог дойти) и запоминаем file_id. Сбой кружка карточку не ломает — итог
 * только в журнал.
 */
export async function sendTelegramCircle(
  api: TelegramApi,
  chatId: string,
  note: { path: string; fileId: string | null },
  deps: {
    download: (path: string) => Promise<Blob | null>;
    remember: (fileId: string) => Promise<unknown>;
  },
): Promise<SendOutcome> {
  if (note.fileId) {
    const r = await api.call("sendVideoNote", { chat_id: chatId, video_note: note.fileId });
    if (r.ok || !rejectedForSure(r)) return telegramOutcome(r);
    // file_id устарел (Telegram отверг) — пробуем загрузить файл заново.
  }
  if (!api.upload) return "failed";
  const file = await deps.download(note.path);
  if (!file) return "failed";
  const r = await api.upload(
    "sendVideoNote",
    { chat_id: chatId },
    { field: "video_note", name: "circle.mp4", data: file },
    { once: true, timeoutMs: 30_000 },
  );
  const fileId = (r.result as { video_note?: { file_id?: unknown } } | undefined)?.video_note
    ?.file_id;
  if (r.ok && typeof fileId === "string" && fileId) await deps.remember(fileId);
  return telegramOutcome(r);
}
