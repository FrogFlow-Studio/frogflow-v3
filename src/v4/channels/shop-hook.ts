/**
 * Ход карточки из вебхука. Магазин не на v4 сюда не попадает: это решает
 * маршрут. Память пишется условно на номер версии. Повтор того же события
 * вторую карточку не шлёт. Проигравшая запись карточку не шлёт.
 */

import type { Tenant } from "@/core/tenant/types";
import { claimInbound } from "../core/depth";
import type { V4Db } from "../core/db";
import { payLane } from "../core/served-by";
import { afterEdit, type CardChannel, type Delivery } from "./card";
import { emptyDraft, type CheckoutShop } from "./checkout-card";
import { emptyMemory, shopTurn, type ShopMemory, type ShopTap } from "./shop-turn";

const SELLER_REPLY = /^reply:[0-9a-f-]{36}\s+/i;

export type ShopEvent = {
  eventId: string;
  channel: CardChannel;
  chatId: string;
  tap: ShopTap;
  windowOpen?: boolean;
};

type TgUpdate = {
  update_id?: number;
  message?: {
    chat?: { id?: number | string };
    text?: string;
    voice?: unknown;
    video_note?: unknown;
    audio?: unknown;
    photo?: Array<{ file_id?: string }>;
  };
  callback_query?: {
    data?: string;
    message?: { chat?: { id?: number | string } };
  };
  message_reaction?: { chat?: { id?: number | string } };
  pre_checkout_query?: unknown;
  chat_member?: unknown;
};

/** Вебхук карточки только у магазина, который уже обслуживает v4. */
export function shopWebhook(servedBy: string | undefined): boolean {
  return payLane(servedBy) === "v4";
}

export function buttonShop(tenant: Pick<Tenant, "vertical">): CheckoutShop {
  const flowers = tenant.vertical === "flowers";
  return {
    physical: flowers,
    flowers,
    countries: [
      {
        id: "KZ",
        label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" },
      },
    ],
    payMethods: [
      { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
    ],
    zones: [],
    dates: [],
    minDate: new Date().toISOString().slice(0, 10),
  };
}

/** Команда продавца `reply:` остаётся прежним путём, не ходом покупателя. */
export function sellerCommand(chatId: string, tap: ShopTap, sellers: ReadonlySet<string>): boolean {
  return tap.kind === "text" && sellers.has(chatId) && SELLER_REPLY.test(tap.text);
}

export function telegramShopEvent(update: TgUpdate, photo?: Uint8Array): ShopEvent | null {
  if (update.update_id == null || update.pre_checkout_query || update.chat_member) return null;
  if (update.message && "successful_payment" in update.message) return null;
  const eventId = String(update.update_id);
  const reactionChat = update.message_reaction?.chat?.id;
  if (reactionChat != null && !update.message && !update.callback_query) {
    return {
      eventId,
      channel: "telegram",
      chatId: String(reactionChat),
      tap: { kind: "reaction" },
    };
  }
  const data = update.callback_query?.data;
  const chatId = update.callback_query?.message?.chat?.id ?? update.message?.chat?.id;
  if (chatId == null) return null;
  const chat = String(chatId);
  if (data) return { eventId, channel: "telegram", chatId: chat, tap: { kind: "button", data } };
  const message = update.message;
  if (!message) return null;
  if (message.voice || message.video_note || message.audio)
    return { eventId, channel: "telegram", chatId: chat, tap: { kind: "voice" } };
  if (message.photo)
    return {
      eventId,
      channel: "telegram",
      chatId: chat,
      tap: { kind: "photo", bytes: photo ?? new Uint8Array() },
    };
  const text = message.text?.trim();
  if (!text) return null;
  if (text === "/start" || text.startsWith("/start "))
    return { eventId, channel: "telegram", chatId: chat, tap: { kind: "start" } };
  return { eventId, channel: "telegram", chatId: chat, tap: { kind: "text", text } };
}

export function zernioShopEvent(payload: {
  id?: string;
  event?: string;
  message?: {
    platform?: string;
    text?: string | null;
    sender?: { id?: string };
    metadata?: { postbackPayload?: string; buttonPayload?: string; storyProductId?: string };
  };
}): ShopEvent | null {
  if (payload.event === "comment.received") return null;
  const platform = payload.message?.platform;
  const channel = platform === "whatsapp" || platform === "instagram" ? platform : null;
  const chatId = payload.message?.sender?.id;
  const eventId = payload.id;
  if (!channel || !chatId || !eventId) return null;
  const story = payload.message?.metadata?.storyProductId;
  if (story) return { eventId, channel, chatId, tap: { kind: "story", productId: story } };
  const button =
    payload.message?.metadata?.postbackPayload ?? payload.message?.metadata?.buttonPayload ?? "";
  if (button) return { eventId, channel, chatId, tap: { kind: "button", data: button } };
  const text = payload.message?.text?.trim() ?? "";
  if (text === "/start" || text.startsWith("/start "))
    return { eventId, channel, chatId, tap: { kind: "start" } };
  if (!text) return { eventId, channel, chatId, tap: { kind: "reaction" } };
  return { eventId, channel, chatId, tap: { kind: "text", text } };
}

export function memoryOf(raw: unknown): ShopMemory {
  const blank = emptyMemory();
  if (!raw || typeof raw !== "object") return blank;
  const row = raw as Partial<ShopMemory>;
  const draft = row.draft;
  return {
    messageId: typeof row.messageId === "string" ? row.messageId : null,
    page: typeof row.page === "number" && row.page >= 0 ? row.page : 0,
    draft: draft && typeof draft === "object" ? { ...emptyDraft(), ...draft } : emptyDraft(),
    offerId: typeof row.offerId === "string" ? row.offerId : null,
    orderId: typeof row.orderId === "string" ? row.orderId : null,
    buyerId: typeof row.buyerId === "string" ? row.buyerId : null,
    handoff: row.handoff === true,
  };
}

type SaveState = "saved" | "lost" | "missing";

async function loadMemory(
  db: V4Db,
  input: { botId: string; channel: CardChannel; chatId: string },
): Promise<{ memory: ShopMemory; rev: number }> {
  const rows = await db.call("load_shop_memory", {
    p_bot_id: input.botId,
    p_channel: input.channel,
    p_external_id: input.chatId,
  });
  const row = rows[0];
  if (!row) return { memory: emptyMemory(), rev: 0 };
  return { memory: memoryOf(row.memory), rev: Number(row.rev ?? 0) };
}

async function saveMemory(
  db: V4Db,
  input: { botId: string; channel: CardChannel; chatId: string; memory: ShopMemory; rev: number },
): Promise<{ rev: number; state: SaveState }> {
  const rows = await db.call("save_shop_memory", {
    p_bot_id: input.botId,
    p_channel: input.channel,
    p_external_id: input.chatId,
    p_memory: input.memory,
    p_rev: input.rev,
  });
  const state = rows[0]?.state;
  if (state !== "saved" && state !== "lost" && state !== "missing")
    return { rev: input.rev, state: "lost" };
  return { rev: Number(rows[0]?.rev ?? input.rev), state };
}

export type CardPost = {
  chatId: string;
  text: string;
  buttons: { label: string; data: string; webAppUrl?: string }[];
  photoUrl?: string;
  editMessageId?: string;
};

export type CardPoster = (
  message: CardPost,
) => Promise<{ outcome: "sent" | "failed" | "unknown"; messageId: string | null }>;

/**
 * Одна отправка. Правку отвергли — новое сообщение один раз.
 * Обрыв и «неизвестно» вторым сообщением не закрываем.
 */
export async function postCard(
  delivery: Delivery,
  chatId: string,
  post: CardPoster,
): Promise<{ outcome: "sent" | "failed" | "unknown"; messageId: string | null }> {
  const card = delivery.card;
  const body: CardPost = {
    chatId,
    text: card.text,
    buttons: card.buttons,
    ...(card.photoUrl ? { photoUrl: card.photoUrl } : {}),
  };
  if (delivery.op === "edit") {
    const edited = await post({ ...body, editMessageId: delivery.messageId });
    if (afterEdit(edited.outcome) === "keep") return edited;
    return post(body);
  }
  return post(body);
}

export async function runShopHook(
  db: V4Db,
  input: {
    botId: string;
    event: ShopEvent;
    shop: CheckoutShop;
    shopBase?: string;
    appUrl?: string;
    send?: CardPoster;
  },
): Promise<{ sent: boolean; duplicate: boolean; lost: boolean; memory: ShopMemory }> {
  const { event } = input;
  const claimed = await claimInbound(db, {
    botId: input.botId,
    channel: `card:${event.channel}`,
    externalId: event.eventId,
  });
  if (!claimed) return { sent: false, duplicate: true, lost: false, memory: emptyMemory() };
  try {
    const loaded = await loadMemory(db, {
      botId: input.botId,
      channel: event.channel,
      chatId: event.chatId,
    });
    const turn = await shopTurn(db, {
      botId: input.botId,
      channel: event.channel,
      chatId: event.chatId,
      shop: input.shop,
      memory: loaded.memory,
      tap: event.tap,
      windowOpen: event.windowOpen,
      eventId: event.eventId,
      ...(input.shopBase ? { shopBase: input.shopBase } : {}),
      ...(input.appUrl ? { appUrl: input.appUrl } : {}),
    });
    const saved = await saveMemory(db, {
      botId: input.botId,
      channel: event.channel,
      chatId: event.chatId,
      memory: turn.memory,
      rev: loaded.rev,
    });
    const card = !turn.silent && turn.delivery ? turn.delivery : null;
    if (saved.state === "lost" || !card || !input.send)
      return { sent: false, duplicate: false, lost: saved.state === "lost", memory: turn.memory };
    const posted = await postCard(card, event.chatId, input.send);
    if (
      posted.outcome === "sent" &&
      posted.messageId &&
      posted.messageId !== turn.memory.messageId
    ) {
      turn.memory.messageId = posted.messageId;
      await saveMemory(db, {
        botId: input.botId,
        channel: event.channel,
        chatId: event.chatId,
        memory: turn.memory,
        rev: saved.state === "saved" ? saved.rev : loaded.rev,
      });
    }
    return {
      sent: posted.outcome === "sent" || posted.outcome === "unknown",
      duplicate: false,
      lost: false,
      memory: turn.memory,
    };
  } catch (e) {
    await db.call("release_inbound", {
      p_bot_id: input.botId,
      p_channel: `card:${event.channel}`,
      p_external_id: event.eventId,
    });
    throw e;
  }
}
