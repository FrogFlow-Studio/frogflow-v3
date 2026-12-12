import type { ZernioInteractiveMetadata } from "@/channels/zernio/message";
import { zernioAttachment, zernioTap } from "./shop-hook";
import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import { claimInbound } from "../core/depth";
import { acceptComment } from "./comments";

/**
 * Тонкий адаптер каналов: разбор события Zernio и запись комментария Instagram.
 * Сообщения покупателя (Telegram, Direct, WhatsApp) идут ходом магазина
 * (telegramShopEvent / zernioShopEvent → shopTurn); обходного обработчика нет
 * (разбор 4.3, 4.7, 5.5).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AdaptResult =
  | { kind: "ignore" }
  | { kind: "duplicate" }
  | { kind: "order"; buyerId: string; orderId: string; reused: boolean }
  | {
      kind: "offer";
      buyerId: string;
      offerId: string;
      currency: string;
      totalMinor: number;
      title: string;
      /** Товар карточки: кнопка «Открыть» ведёт на него в Mini App. */
      productId?: string;
      photoUrl?: string;
    }
  | { kind: "receipt"; buyerId: string; orderId: string }
  | { kind: "buttons"; buyerId: string; text: string }
  | { kind: "comment"; buyerId: string; verdict: string }
  | { kind: "reply"; buyerId: string; text: string }
  | { kind: "seller_reply"; wrote: boolean }
  | { kind: "silent"; reason: string }
  | { kind: "refused"; code: string };

async function once(db: V4Db, botId: string, channel: string, claimId: string): Promise<boolean> {
  return claimInbound(db, { botId, channel, externalId: claimId });
}

/** Сорвавшаяся обработка снимает заявку: повтор вебхука — не «уже было». */
async function claimed<T>(
  db: V4Db,
  botId: string,
  channel: string,
  claimId: string,
  work: () => Promise<T>,
): Promise<T | { kind: "duplicate" }> {
  if (!(await once(db, botId, channel, claimId))) return { kind: "duplicate" };
  try {
    return await work();
  } catch (e) {
    await db.call("release_inbound", {
      p_bot_id: botId,
      p_channel: channel,
      p_external_id: claimId,
    });
    throw e;
  }
}

const markupState = {
  lastGoodBp: null as number | null,
  cache: null as { at: number; bp: number } | null,
};

/** Процент оператора. Ошибка чтения бросается, чтобы сработал запасной путь и дело. */
export async function shopMarkupBp(db: V4Db, botId: string): Promise<number> {
  const { markupBp, v4MarkupSource } = await import("../agent/wallet");
  const { serviceDb } = await import("@/core/db/client.server");
  const readPercent = async () => {
    const { data, error } = await serviceDb()
      .from("operator_settings")
      .select("value")
      .eq("key", "ai_markup_percent")
      .maybeSingle();
    if (error) throw serverFailure(error.message);
    if (!data || data.value == null || data.value === "")
      throw new Error("ai_markup_percent missing");
    const n = Number(data.value);
    if (!Number.isFinite(n)) throw new Error("ai_markup_percent bad");
    return n;
  };
  return (await markupBp(v4MarkupSource(db, readPercent, botId), markupState)).bp;
}

export async function adaptComment(
  db: V4Db,
  input: {
    botId: string;
    claimId: string;
    externalId: string;
    postId: string | null;
    commenterId: string;
    text: string;
    commentedAt: Date;
    accountId?: string | null;
  },
): Promise<AdaptResult> {
  return claimed(db, input.botId, "instagram", input.claimId, async () => {
    const row = await acceptComment(db, input);
    return { kind: "comment" as const, buyerId: row.buyerId, verdict: row.verdict };
  });
}

export type ZernioIntent =
  | { type: "buy"; channel: "instagram" | "whatsapp"; externalId: string; productId: string }
  | { type: "offer"; channel: "instagram" | "whatsapp"; externalId: string; offerId: string }
  | { type: "text"; channel: "instagram" | "whatsapp"; externalId: string; text: string }
  | {
      type: "comment";
      externalId: string;
      postId: string | null;
      commenterId: string;
      text: string;
    }
  | { type: "ignore" };

/** Разбор события Zernio без записи. Кнопка товара — `buy:<uuid>`, карточка — `offer:<код>`. */
export function zernioIntent(payload: {
  id?: string;
  event?: string;
  message?: {
    platform?: string;
    text?: string | null;
    direction?: string;
    sender?: { id?: string };
    metadata?: ZernioInteractiveMetadata;
    attachments?: Parameters<typeof zernioAttachment>[0];
  };
  /** Настоящее место нажатия у Zernio — корень события (как в v3). */
  metadata?: ZernioInteractiveMetadata;
  post?: { id?: string; platformPostId?: string };
  comment?: {
    id?: string;
    postId?: string | null;
    platformPostId?: string;
    commenterId?: string;
    text?: string;
    author?: { id?: string; username?: string };
  };
}): ZernioIntent {
  if (payload.event === "comment.received" && payload.comment?.text) {
    const commenterId =
      payload.comment.commenterId || payload.comment.author?.id || payload.comment.author?.username;
    if (commenterId) {
      return {
        type: "comment",
        externalId: payload.comment.id || commenterId,
        postId:
          payload.comment.postId ||
          payload.comment.platformPostId ||
          payload.post?.id ||
          payload.post?.platformPostId ||
          null,
        commenterId,
        text: payload.comment.text,
      };
    }
  }
  // Исходящее (продавец руками, наши же ответы, сценарий Zernio) — не реплика покупателя.
  if (payload.message?.direction === "outgoing") return { type: "ignore" };
  const platform = payload.message?.platform;
  const channel = platform === "whatsapp" || platform === "instagram" ? platform : null;
  const externalId = payload.message?.sender?.id;
  if (!channel || !externalId) return { type: "ignore" };
  const button = zernioTap(payload);
  const offer = /^offer:([A-HJ-NP-Z2-9]{8})$/i.exec(button);
  if (offer) return { type: "offer", channel, externalId, offerId: offer[1]!.toUpperCase() };
  const buy = /^buy:([0-9a-f-]{36})$/i.exec(button);
  if (buy && UUID.test(buy[1]!)) return { type: "buy", channel, externalId, productId: buy[1]! };
  const text = payload.message?.text?.trim();
  if (text) return { type: "text", channel, externalId, text };
  // Нажатие без подписи (Instagram postback) — тоже реплика покупателя: его
  // разбирает ход магазина (zernioShopEvent), а не «игнор» до него (34.4).
  if (button) return { type: "text", channel, externalId, text: button };
  // Фото (чек) и голосовое приходят вложением без подписи: без этой строки событие
  // становилось «игнором», и чек из Direct или WhatsApp не доходил до заказа (34.4).
  if (zernioAttachment(payload.message?.attachments))
    return { type: "text", channel, externalId, text: "" };
  return { type: "ignore" };
}
