import type { V4Db } from "./db";

/**
 * Оценки товаров (124, модуль review_request), как в v3 (core/reviews): через N дней
 * после выдачи покупателю уходит одна просьба оценить товар кнопками 1–5; одна оценка
 * на покупателя и товар, повтор обновляет; право — выданный заказ с товаром. Просьбы
 * ставит крон (queue_review_asks в tick), шлёт крон уведомлений.
 */

export const REVIEW_ASK_MIN_DAYS = 1;
export const REVIEW_ASK_MAX_DAYS = 30;

export function validReviewAskDays(days: number): boolean {
  return Number.isInteger(days) && days >= REVIEW_ASK_MIN_DAYS && days <= REVIEW_ASK_MAX_DAYS;
}

/** Ответ кнопки «rate:<товар>:<1–5>»; иначе null. */
export function parseRateData(data: string): { productId: string; rating: number } | null {
  const m = /^rate:([0-9a-f-]{36}):([1-5])$/i.exec(data);
  return m ? { productId: m[1]!, rating: Number(m[2]) } : null;
}

export async function reviewAskDays(db: V4Db, botId: string): Promise<number> {
  const v = (await db.call("review_ask_days", { p_bot_id: botId }))[0]?.review_ask_days;
  return v == null ? 3 : Number(v);
}

export async function setReviewAskDays(
  db: V4Db,
  input: { botId: string; days: number },
): Promise<{ ok: true; days: number } | { ok: false; code: "bad_days" }> {
  if (!validReviewAskDays(input.days)) return { ok: false, code: "bad_days" };
  const v = (await db.call("set_review_ask_days", { p_bot_id: input.botId, p_days: input.days }))[0]
    ?.set_review_ask_days;
  return { ok: true, days: Number(v) };
}

export async function saveReview(
  db: V4Db,
  input: { botId: string; buyerId: string; productId: string; rating: number },
): Promise<boolean> {
  const r = await db.call("save_review", {
    p_bot_id: input.botId,
    p_buyer_id: input.buyerId,
    p_product_id: input.productId,
    p_rating: input.rating,
  });
  return r[0]?.save_review === true;
}

export async function productRating(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<{ avg: number; count: number } | null> {
  const r = (await db.call("product_rating", { p_bot_id: botId, p_product_id: productId }))[0];
  const count = Number(r?.n ?? 0);
  return count > 0 ? { avg: Number(r?.avg), count } : null;
}

export type ReviewRow = {
  id: string;
  productId: string;
  productTitle: string;
  buyerId: string;
  buyerName: string | null;
  rating: number;
  comment: string | null;
  source: string;
  updatedAt: string;
};

export const REVIEWS_PAGE = 50;

/** Оценки магазина, новые сверху, страницей. more — есть следующая. */
export async function listReviews(
  db: V4Db,
  botId: string,
  page = 0,
): Promise<{ rows: ReviewRow[]; more: boolean }> {
  const r = await db.call("reviews_page", {
    p_bot_id: botId,
    p_offset: Math.max(0, page) * REVIEWS_PAGE,
    p_limit: REVIEWS_PAGE + 1,
  });
  return {
    rows: r.slice(0, REVIEWS_PAGE).map((x) => ({
      id: String(x.id),
      productId: String(x.product_id),
      productTitle: String(x.product_title ?? ""),
      buyerId: String(x.buyer_id),
      buyerName: x.buyer_name == null ? null : String(x.buyer_name),
      rating: Number(x.rating),
      comment: x.comment == null ? null : String(x.comment),
      source: String(x.source),
      updatedAt: String(x.updated_at),
    })),
    more: r.length > REVIEWS_PAGE,
  };
}
