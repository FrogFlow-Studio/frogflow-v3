/**
 * Оплата звёздами Telegram (Stars) в магазине v4 (разбор 06.12: дыра 11, 4.4;
 * решение Якова 12.12 — перенести из v3, `channels/telegram/update/payments.ts`).
 *
 * Как в v3: модуль магазина `telegram_stars` и курс «1 ⭐ = X» в настройках
 * (`app_settings.stars_rate`). Счёт — ссылка `createInvoiceLink` в XTR, кнопка
 * «Оплатить» её открывает. Перед списанием Telegram спрашивает бота
 * (`pre_checkout_query`): заказ наш, открыт, это тот покупатель, звёзд столько же.
 * После списания (`successful_payment`) — запись в книгу v4 тем же путём, что у
 * шлюзов: долг заказа в его валюте, номер платежа Telegram — ключ повтора.
 * Только Telegram: в Instagram и WhatsApp звёзд нет.
 */

import { openCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { orderMoney, recordPayment } from "../core/money/money";
import type { CardLang } from "./card";

export const STARS_KIND = "stars";

/** Метка счёта: заказ v4 и чат покупателя, которому выдали счёт. Не больше 128 байт. */
const PREFIX = "v4s:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function starsPayload(orderId: string, chatId: string): string {
  return `${PREFIX}${orderId}:${chatId}`;
}

export function parseStarsPayload(
  payload: string | null | undefined,
): { orderId: string; chatId: string } | null {
  if (!payload?.startsWith(PREFIX)) return null;
  const [orderId, chatId, extra] = payload.slice(PREFIX.length).split(":");
  if (extra !== undefined || !orderId || !UUID.test(orderId) || !chatId || !/^-?\d+$/.test(chatId))
    return null;
  return { orderId: orderId.toLowerCase(), chatId };
}

/** Сколько звёзд за долг заказа; null — звёзды у магазина не настроены или нет курса валют. */
export type StarsFor = (dueMinor: number, currency: string) => Promise<number | null>;

export type PreCheckoutQuery = {
  id: string;
  from: { id: number; language_code?: string };
  currency: string;
  total_amount: number;
  invoice_payload: string;
};

export type SuccessfulPayment = {
  currency: string;
  total_amount: number;
  invoice_payload: string;
  telegram_payment_charge_id?: string;
};

const STALE: Record<CardLang, string> = {
  ru: "Заказ уже оплачен или изменился. Откройте его в чате ещё раз.",
  kk: "Тапсырыс төленіп қойған немесе өзгерген. Оны чатта қайта ашыңыз.",
  en: "This order is already paid or has changed. Please open it in the chat again.",
  uz: "Buyurtma allaqachon to'langan yoki o'zgargan. Uni chatda qayta oching.",
};

export function staleText(languageCode: string | undefined): string {
  const l = (languageCode ?? "").slice(0, 2).toLowerCase();
  return STALE[(l in STALE ? l : "ru") as CardLang];
}

/**
 * Можно ли списать звёзды. Ответить Telegram нужно за 10 секунд, поэтому только
 * чтение: заказ открыт, долг есть, счёт выдан этому покупателю, звёзд столько,
 * сколько долг стоит сейчас (промокод после выдачи счёта — отказ, покупатель
 * откроет заказ снова и получит новый счёт).
 */
export async function preCheckoutOk(
  db: V4Db,
  botId: string,
  q: PreCheckoutQuery,
  starsFor: StarsFor,
): Promise<boolean> {
  if (q.currency !== "XTR") return false;
  const meta = parseStarsPayload(q.invoice_payload);
  if (!meta || meta.chatId !== String(q.from.id)) return false;
  const status = await db.call("order_status", { p_bot_id: botId, p_order_id: meta.orderId });
  if (status[0]?.order_status !== "open") return false;
  const money = await orderMoney(db, botId, meta.orderId);
  if (!money || !(money.dueMinor > 0)) return false;
  const expected = await starsFor(money.dueMinor, money.currency);
  return expected !== null && expected === q.total_amount;
}

/**
 * Звёзды списаны: запись в книгу. Деньги уже у продавца, поэтому молчать нельзя:
 * не нашли заказ или книга отказала — дело продавцу (как шлюз, 13.2), заказ
 * закрыли между проверкой и оплатой — запись в книге, дело откроет сама база
 * (payment_on_closed). Повтор того же платежа — та же запись.
 */
export async function recordStarsPayment(
  db: V4Db,
  botId: string,
  fromId: number | undefined,
  pay: SuccessfulPayment,
): Promise<"recorded" | "duplicate" | "unapplied" | "ignored"> {
  if (pay.currency !== "XTR") return "ignored";
  const meta = parseStarsPayload(pay.invoice_payload);
  if (!meta) return "ignored";
  const ref = pay.telegram_payment_charge_id?.trim() || `stars:${meta.orderId}:${pay.total_amount}`;
  const detail = {
    stars: pay.total_amount,
    external_ref: ref,
    order_id: meta.orderId,
    chat_id: meta.chatId,
  };
  const unapplied = async (code: string) => {
    const opened = await openCase(db, {
      botId,
      kind: "payment_unmatched",
      dedupeKey: `pay:stars:${ref}`,
      by: STARS_KIND,
      ...(code === "order_not_found" ? {} : { orderId: meta.orderId }),
      detail: { code, ...detail },
    });
    if (!opened.ok) throw new Error(`v4:${opened.code}`);
    return "unapplied" as const;
  };
  if (fromId === undefined || String(fromId) !== meta.chatId) return unapplied("buyer_mismatch");
  const money = await orderMoney(db, botId, meta.orderId);
  if (!money) return unapplied("order_not_found");
  // Сумма — то, что долг стоил в звёздах при проверке перед оплатой. Долг уже 0:
  // это повтор того же платежа (запись уже есть) или второй счёт — его решает продавец.
  const amountMinor = money.dueMinor > 0 ? money.dueMinor : money.totalMinor;
  const r = await recordPayment(db, {
    botId,
    orderId: meta.orderId,
    amountMinor,
    currency: money.currency,
    method: "stars",
    externalRef: ref,
    note: `Telegram Stars: ${pay.total_amount} ⭐`,
    by: STARS_KIND,
  });
  if (!r.ok) return unapplied(r.code);
  return r.value.duplicate ? "duplicate" : "recorded";
}

/** Ссылка на счёт в звёздах для «Оплатить». null — звёзды не настроены или Telegram не ответил. */
export async function starsInvoiceLink(
  order: { orderId: string; no: number; dueMinor: number; currency: string; chatId: string },
  starsFor: StarsFor,
  createInvoiceLink: (params: Record<string, unknown>) => Promise<string | null>,
): Promise<string | null> {
  if (!(order.dueMinor > 0) || !order.chatId) return null;
  const stars = await starsFor(order.dueMinor, order.currency);
  if (!stars) return null;
  return createInvoiceLink({
    title: `№${order.no}`,
    description: `Telegram Stars · №${order.no}`,
    payload: starsPayload(order.orderId, order.chatId),
    currency: "XTR",
    prices: [{ label: `№${order.no}`, amount: stars }],
  });
}
