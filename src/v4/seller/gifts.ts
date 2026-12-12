import type { V4Db } from "../core/db";
import { laneOf } from "@/core/tenant/directory";
import type { CardLang } from "../channels/card";

/**
 * Сертификаты. Задаток и остаток заказа показывает карточка заказа (orderCard):
 * «Оплачено» только когда книга закрыла остаток. Магазин не на v4 эти записи не получает. Реферал —
 * `referral.ts`, пример ниши — `niches.ts` (раньше всё лежало в `friday.ts`).
 */
type L = Record<CardLang, string>;
const langOf = (lang?: string): CardLang =>
  lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";

const GIFT: L = {
  ru: "Сертификат {code}: номинал {face}, остаток {left}",
  kk: "Сертификат {code}: номинал {face}, қалдық {left}",
  en: "Certificate {code}: face {face}, balance {left}",
  uz: "Sertifikat {code}: nominal {face}, qoldiq {left}",
};

const money = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;

export function giftText(input: {
  code: string;
  faceMinor: number;
  balanceMinor: number;
  currency: string;
  lang?: string;
}): string {
  const l = langOf(input.lang);
  return GIFT[l]
    .replace("{code}", input.code)
    .replace("{face}", money(input.faceMinor, input.currency))
    .replace("{left}", money(input.balanceMinor, input.currency));
}

/** Сертификаты на продажу (111, 19.6): товары вида gift, цена — номинал. */
export type GiftOffer = { id: string; title: string; priceMinor: number; currency: string };

export async function giftOffers(db: V4Db, botId: string): Promise<GiftOffer[]> {
  const rows = await db.call("gift_offers", { p_bot_id: botId });
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    priceMinor: Number(r.price_minor),
    currency: String(r.currency),
  }));
}

export type Gate = { ok: false; code: "not_v4" } | { ok: true };

export function gate(servedBy: string | null | undefined): Gate {
  return laneOf(servedBy ?? undefined) === "v4" ? { ok: true } : { ok: false, code: "not_v4" };
}

export async function issueGift(
  db: V4Db,
  input: {
    botId: string;
    code: string;
    faceMinor: number;
    currency: string;
    buyerId: string | null;
    servedBy?: string | null;
  },
): Promise<{ ok: true; id: string | null } | { ok: false; code: "not_v4" }> {
  const g = gate(input.servedBy);
  if (!g.ok) return g;
  const id = (
    await db.call("issue_gift", {
      p_bot_id: input.botId,
      p_code: input.code,
      p_face_minor: input.faceMinor,
      p_currency: input.currency,
      p_buyer_id: input.buyerId,
    })
  )[0]?.issue_gift;
  return { ok: true, id: typeof id === "string" ? id : null };
}

export async function redeemGift(
  db: V4Db,
  input: {
    botId: string;
    code: string;
    orderId: string;
    buyerId: string;
    servedBy?: string | null;
  },
): Promise<{ ok: true; amountMinor: number } | { ok: false; code: "not_v4" }> {
  const g = gate(input.servedBy);
  if (!g.ok) return g;
  return { ok: true, amountMinor: await applyGift(db, input) };
}

/**
 * Погасить сертификат на открытый неоплаченный заказ покупателя (100): сумма
 * заказа уменьшается, в истории — событие «gift». 0 — не погашено (нет кода,
 * чужой, другая валюта, заказ уже с деньгами или ссылкой). Ход магазина зовёт
 * без флага: он сам и есть путь v4.
 */
export async function applyGift(
  db: V4Db,
  input: { botId: string; code: string; orderId: string; buyerId: string; by?: string },
): Promise<number> {
  return Number(
    (
      await db.call("redeem_gift", {
        p_bot_id: input.botId,
        p_code: input.code.trim(),
        p_order_id: input.orderId,
        p_buyer_id: input.buyerId,
        p_by: input.by ?? "seller",
      })
    )[0]?.redeem_gift ?? 0,
  );
}
