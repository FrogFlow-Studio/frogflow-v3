import { attempt, type V4Db, type V4Result } from "./db";
import { serverFailure } from "@/lib/server-failure";

/**
 * Ограниченные предложения (132, модуль limited_offers), как в v3 (core/offers):
 * скидка в процентах или новая цена на товар (и его варианты) до даты и, по
 * желанию, на N штук. Скидку считает база в v4.price_minor — карточка,
 * предложение и заказ видят одну цену.
 */
export type LimitedOffer = {
  id: string;
  productId: string;
  productTitle: string;
  percent: number;
  newPriceMinor: number | null;
  basePriceMinor: number;
  currency: string;
  startsAt: string;
  endsAt: string;
  limit: number | null;
  sold: number;
  title: string | null;
  stoppedAt: string | null;
  /** «Позвать покупателей» (144): когда и скольким поставлено. */
  announcedAt: string | null;
  announcedCount: number | null;
  /** Напоминание «кончается завтра» поставлено. */
  remindedAt: string | null;
  live: boolean;
};

const num = (v: unknown) => (v == null ? null : Number(v));
const s = (v: unknown) => (typeof v === "string" ? v : null);

export async function listLimitedOffers(db: V4Db, botId: string): Promise<LimitedOffer[]> {
  const rows = await db.call("limited_offers_list", { p_bot_id: botId });
  const list = (rows[0]?.limited_offers_list ?? []) as Record<string, unknown>[];
  return list.map((r) => ({
    id: String(r.id),
    productId: String(r.product_id),
    productTitle: String(r.product_title ?? ""),
    percent: Number(r.percent),
    newPriceMinor: num(r.new_price_minor),
    basePriceMinor: Number(r.base_price_minor ?? 0),
    currency: String(r.currency ?? ""),
    startsAt: String(r.starts_at),
    endsAt: String(r.ends_at),
    limit: num(r.limit),
    sold: Number(r.sold ?? 0),
    title: s(r.title),
    stoppedAt: s(r.stopped_at),
    announcedAt: s(r.announced_at),
    announcedCount: num(r.announced_count),
    remindedAt: s(r.reminded_at),
    live: r.live === true,
  }));
}

export type LimitedOfferInput = {
  botId: string;
  productId: string;
  /** Процент 1–99 или новая цена в базовой валюте (тогда процент считает база). */
  percent?: number | null;
  newPriceMinor?: number | null;
  startsAt?: string | null;
  endsAt: string;
  limit?: number | null;
  title?: string | null;
  by: string;
};

export async function saveLimitedOffer(
  db: V4Db,
  input: LimitedOfferInput,
): Promise<V4Result<string>> {
  return attempt(async () => {
    const rows = await db.call("save_limited_offer", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_percent: input.percent ?? null,
      p_new_price_minor: input.newPriceMinor ?? null,
      p_starts_at: input.startsAt ?? null,
      p_ends_at: input.endsAt,
      p_limit: input.limit ?? null,
      p_title: input.title ?? null,
      p_by: input.by,
    });
    return String(rows[0]?.save_limited_offer);
  });
}

/** Остановить: true — остановили сейчас, false — уже была остановлена. */
export async function stopLimitedOffer(
  db: V4Db,
  botId: string,
  id: string,
): Promise<V4Result<boolean>> {
  return attempt(async () => {
    const rows = await db.call("stop_limited_offer", { p_bot_id: botId, p_id: id });
    return rows[0]?.stop_limited_offer === true;
  });
}

/**
 * «Позвать покупателей» (144): один раз на действующую акцию, уведомление каждому
 * не заблокированному покупателю. Число — скольким поставлено; offer_announced —
 * уже звали, bad_status — акция не идёт.
 */
export async function announceLimitedOffer(
  db: V4Db,
  botId: string,
  id: string,
): Promise<V4Result<number>> {
  return attempt(async () => {
    const rows = await db.call("announce_limited_offer", { p_bot_id: botId, p_id: id });
    const n = rows[0]?.announce_limited_offer;
    if (n === undefined || n === null)
      throw serverFailure("v4.announce_limited_offer: пустой ответ");
    return Number(n);
  });
}

export type OfferBadge = {
  percent: number;
  endsAt: string;
  left: number | null;
  /** Часовой пояс магазина: дата конца — по его часам. */
  timeZone?: string;
};

/** Действующая акция товара для карточки покупателя; нет — null. */
export async function offerBadge(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<OfferBadge | null> {
  const rows = await db.call("limited_offer_badge", { p_bot_id: botId, p_product_id: productId });
  const r = rows[0]?.limited_offer_badge as Record<string, unknown> | null | undefined;
  if (!r || r.percent == null) return null;
  const tz = s(r.tz);
  return {
    percent: Number(r.percent),
    endsAt: String(r.ends_at),
    left: num(r.left),
    ...(tz ? { timeZone: tz } : {}),
  };
}

type Lang = "ru" | "kk" | "en" | "uz";
const LOCALE: Record<Lang, string> = { ru: "ru-RU", kk: "kk-KZ", en: "en-GB", uz: "uz-UZ" };
const BADGE: Record<Lang, { until: string; left: string }> = {
  ru: { until: "🔥 Акция −{p}% до {d}", left: "осталось {n} шт." },
  kk: { until: "🔥 Акция −{p}% {d} дейін", left: "{n} дана қалды" },
  en: { until: "🔥 Sale −{p}% until {d}", left: "{n} left" },
  uz: { until: "🔥 Aksiya −{p}% {d} gacha", left: "{n} dona qoldi" },
};

/** Строка карточки: «🔥 Акция −20% до 15.12, осталось 3 шт.» на языке покупателя. */
export function offerBadgeLine(lang: Lang, b: OfferBadge, timeZone = b.timeZone): string {
  const w = BADGE[lang];
  const d = new Date(b.endsAt).toLocaleString(LOCALE[lang], {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  });
  const head = w.until.replace("{p}", String(b.percent)).replace("{d}", d);
  return b.left == null ? head : `${head}, ${w.left.replace("{n}", String(b.left))}`;
}
