import type { SendOutcome } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { recordPayment } from "../core/money/money";
import type { LedgerMethod } from "../core/money/money";
import { laneOf } from "@/core/tenant/directory";
import type { CardLang, ShopCard } from "../channels/card";
import { PAID } from "../channels/buyer-texts";

/**
 * Счёт в чат (среда): карточка с суммой и «Оплатить». Это не «отправить товар».
 * Отметка до отправки, ключ — заказ и чат. Повтор и обрыв вторую карточку не шлют.
 * «Оплачено» пишется только после строки книги.
 *
 * Имя — «запрос оплаты» (pay request), не «счёт»: счёт платформы продавцу —
 * `v4.invoices` в `platform.ts`, другие таблицы и другие деньги (18.8).
 * Канал отметки в `claim_inbound` остаётся "invoice", чтобы прежние отметки
 * не дали второй карточки.
 */
type L = Record<CardLang, string>;
const TITLE: L = {
  ru: "Счёт к оплате",
  kk: "Төлем шоты",
  en: "Invoice",
  uz: "To'lov hisobi",
};
const PAY: L = { ru: "Оплатить", kk: "Төлеу", en: "Pay", uz: "To'lash" };

const langOf = (lang?: string): CardLang =>
  lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";

export function payRequestCard(input: {
  amountMinor: number;
  currency: string;
  orderId: string;
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang);
  const money = `${(input.amountMinor / 100).toFixed(2)} ${input.currency}`;
  return {
    screen: "order",
    text: `${TITLE[l]}\n${money}`,
    buttons: [{ label: PAY[l], data: `paynow:${input.orderId}` }],
  };
}

export function paidPayRequestCard(input: {
  amountMinor: number;
  currency: string;
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang);
  const money = `${(input.amountMinor / 100).toFixed(2)} ${input.currency}`;
  return { screen: "order", text: `${PAID[l]}\n${money}`, buttons: [] };
}

export type PayRequestPost = (card: ShopCard) => Promise<SendOutcome>;

export async function issuePayRequest(
  db: V4Db,
  input: {
    botId: string;
    orderId: string;
    chatId: string;
    amountMinor: number;
    currency: string;
    lang?: string;
    servedBy?: string | null;
  },
  post: PayRequestPost,
): Promise<
  { ok: true; sent: boolean; repeat: boolean } | { ok: false; code: "not_v4" | "bad_input" }
> {
  if (laneOf(input.servedBy ?? undefined) !== "v4") return { ok: false, code: "not_v4" };
  if (!input.chatId || input.amountMinor <= 0) return { ok: false, code: "bad_input" };
  const claimed = (
    await db.call("claim_inbound", {
      p_bot_id: input.botId,
      p_channel: "invoice",
      p_external_id: `${input.orderId}:${input.chatId}`,
    })
  )[0]?.claim_inbound;
  if (claimed !== true) return { ok: true, sent: false, repeat: true };
  const outcome = await post(
    payRequestCard({
      amountMinor: input.amountMinor,
      currency: input.currency,
      orderId: input.orderId,
      ...(input.lang ? { lang: input.lang } : {}),
    }),
  );
  // Точно не ушло — заявку снимаем, следующий счёт по этому заказу уйдёт (разбор 06.12,
  // 12.7). «Неизвестно» не снимаем: могло дойти, второй карточки не шлём.
  if (outcome === "failed")
    await db.call("release_inbound", {
      p_bot_id: input.botId,
      p_channel: "invoice",
      p_external_id: `${input.orderId}:${input.chatId}`,
    });
  return { ok: true, sent: outcome === "sent", repeat: false };
}

/** Книга раньше слова «оплачено». Тот же номер платежа — одна строка. */
export async function settlePayRequest(
  db: V4Db,
  input: {
    botId: string;
    orderId: string;
    amountMinor: number;
    currency: string;
    method: LedgerMethod;
    externalRef: string;
    by: string;
    lang?: string;
  },
): Promise<{ ok: true; card: ShopCard; entryId: number } | { ok: false; code: string }> {
  const paid = await recordPayment(db, {
    botId: input.botId,
    orderId: input.orderId,
    amountMinor: input.amountMinor,
    currency: input.currency,
    method: input.method,
    externalRef: input.externalRef,
    by: input.by,
  });
  if (!paid.ok) return paid;
  return {
    ok: true,
    entryId: paid.value.entryId,
    card: paidPayRequestCard({
      amountMinor: input.amountMinor,
      currency: input.currency,
      ...(input.lang ? { lang: input.lang } : {}),
    }),
  };
}
