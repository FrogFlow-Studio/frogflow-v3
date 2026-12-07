import { openCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import type { Job, JobHandler } from "../jobs/runner";
import { productStock } from "../core/platform";
import { createOffer } from "../seller/offers";
import { productCard, type CardChannel } from "./card";
import type { WaitPost } from "./funnel-wait";

/**
 * «Отправить товар в чат» (058): панель ставит задачу offer_card, крон v4 собирает
 * карточку товара с «Купить» (предложение на покупателя) и шлёт в его последний
 * канал. Instagram и WhatsApp — только в открытое окно 24 часа: окно закрыто — не
 * шлём. «Один раз»: задача с ключом (разговор, ref); вторая попытка той же задачи
 * (аренда истекла после отправки) не шлёт — могло дойти. Не ушло точно или могло
 * не уйти — дело продавцу (10.5). Исходящее предложение (origin seller, 105) не
 * напоминается («Вы выбрали»).
 */
export const OFFER_CARD = "offer_card";

export type OfferToCase = "queued" | "repeat" | "closed" | "no_buyer" | "no_product";

export async function offerToCase(
  db: V4Db,
  input: { botId: string; caseId: string; productId: string; ref: string },
): Promise<OfferToCase> {
  const r = (
    await db.call("offer_to_case", {
      p_bot_id: input.botId,
      p_case_id: input.caseId,
      p_product_id: input.productId,
      p_ref: input.ref,
    })
  )[0]?.offer_to_case;
  const known: OfferToCase[] = ["queued", "repeat", "closed", "no_buyer", "no_product"];
  return known.find((k) => k === r) ?? "closed";
}

type Address = {
  channel?: string;
  external_id?: string;
  conversation_id?: string | null;
  account_id?: string | null;
  language?: string;
};

export function offerCardHandler(
  db: V4Db,
  post: WaitPost,
  now: () => number = Date.now,
): JobHandler {
  return async (job: Job) => {
    if (!job.botId) return { ok: true };
    const botId = job.botId;
    const buyerId = typeof job.payload.buyer_id === "string" ? job.payload.buyer_id : null;
    const productId = typeof job.payload.product_id === "string" ? job.payload.product_id : null;
    const caseId = typeof job.payload.case_id === "string" ? job.payload.case_id : null;
    if (!buyerId || !productId) return { ok: true };
    // Продавец нажал «Отправить» и ждёт: всё, что не дошло точно, — дело ему (10.5).
    const notSent = (why: "unsure" | "no_address" | "window_closed" | "failed") =>
      openCase(db, {
        botId,
        kind: "seller_request",
        dedupeKey: `offer_not_sent:j${job.id}`,
        by: "offer_card",
        buyerId,
        detail: {
          reason: why === "window_closed" ? "window_closed" : "offer_not_sent",
          why,
          ...(caseId ? { case_id: caseId } : {}),
        },
      }).then(
        () => ({ ok: true as const }),
        (e: unknown) => {
          console.error(`[v4:offer_card] дело «не ушло» не открылось: ${String(e)}`);
          return { ok: true as const };
        },
      );
    // Вторая попытка: первая могла отправить и не дожить до отметки — не дублируем,
    // но продавцу говорим, что карточка могла не дойти.
    if (job.attempts > 1) return notSent("unsure");
    const addr = (await db.call("buyer_address", { p_bot_id: botId, p_buyer_id: buyerId }))[0]
      ?.buyer_address as Address | null | undefined;
    const channel = addr?.channel as CardChannel | undefined;
    if (
      !addr?.external_id ||
      (channel !== "telegram" && channel !== "instagram" && channel !== "whatsapp")
    )
      return notSent("no_address");
    const chat = (
      await db.call("chat_address", {
        p_bot_id: botId,
        p_channel: channel,
        p_external_id: addr.external_id,
        p_now: new Date(now()).toISOString(),
      })
    )[0];
    if (channel !== "telegram" && chat?.window_open !== true) return notSent("window_closed");
    const made = await createOffer(db, {
      botId,
      buyerId,
      productIds: [productId],
      mode: "live",
      origin: "seller",
    });
    if (!made.ok) return notSent("failed");
    const item = made.offer.items[0];
    const stock = await productStock(db, botId, productId);
    const card = productCard({
      title: item?.title ?? "",
      totalMinor: made.offer.totalMinor,
      currency: made.offer.currency,
      offerId: made.offer.offerId,
      productId,
      lang: addr.language ?? "ru",
      ...(stock ? { stock } : {}),
    });
    const outcome = await post({
      botId,
      channel,
      chatId: addr.external_id,
      address: {
        conversationId:
          (chat?.conversation_id as string | null | undefined) ?? addr.conversation_id ?? null,
        accountId: (chat?.account_id as string | null | undefined) ?? addr.account_id ?? null,
      },
      card: {
        chatId: addr.external_id,
        text: card.text,
        buttons: card.buttons,
        ...(card.photoUrl ? { photoUrl: card.photoUrl } : {}),
      },
    });
    if (outcome === "failed") return notSent("failed");
    return { ok: true };
  };
}
