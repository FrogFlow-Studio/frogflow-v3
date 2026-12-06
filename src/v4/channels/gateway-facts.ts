/**
 * Факты оплаты для книги v4. Поле читается только там, где его кладёт шлюз.
 * Числовой номер заказа v3 сюда не попадает: заказ v4 — uuid.
 * Неуспешный статус — null, в книгу ничего не пишется.
 */

import type { Gateway } from "../core/platform";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type V4Paid = {
  orderId: string;
  amountMinor: number;
  currency: string;
  externalRef: string;
  /** Пометка в книгу: валюта карты, если она не валюта формы (Продамус). */
  note?: string;
};

function uuid(v: unknown): string | null {
  return typeof v === "string" && UUID.test(v) ? v : null;
}

function minorFromMajor(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function paid(
  orderId: string | null,
  amountMinor: number | null,
  currency: unknown,
  ref: unknown,
): V4Paid | null {
  const externalRef = ref == null ? "" : String(ref);
  const cur = String(currency ?? "")
    .trim()
    .toUpperCase();
  if (!orderId || amountMinor == null || !/^[A-Z]{3}$/.test(cur) || !externalRef) return null;
  return { orderId, amountMinor, currency: cur, externalRef };
}

function stripe(payload: unknown): V4Paid | null {
  const ev = payload as {
    type?: string;
    data?: {
      object?: {
        object?: string;
        id?: string;
        payment_status?: string;
        amount_total?: number;
        currency?: string;
        payment_intent?: string | null;
        metadata?: { v4_order_id?: string } | null;
      };
    };
  };
  const s = ev.data?.object;
  if (!s || s.object !== "checkout.session") return null;
  if (
    ev.type !== "checkout.session.completed" &&
    ev.type !== "checkout.session.async_payment_succeeded"
  )
    return null;
  if (s.payment_status !== "paid") return null;
  const amount = typeof s.amount_total === "number" ? Math.round(s.amount_total) : null;
  return paid(
    uuid(s.metadata?.v4_order_id),
    amount && amount > 0 ? amount : null,
    s.currency,
    s.payment_intent || s.id,
  );
}

function prodamus(payload: unknown): V4Paid | null {
  const n = payload as {
    payment_status?: string;
    sum?: unknown;
    form_currency?: unknown;
    currency?: unknown;
    order_id?: unknown;
    order_num?: unknown;
    v4_order_id?: unknown;
  };
  if (String(n.payment_status ?? "") !== "success") return null;
  // Номер платежа — order_id Продамуса, свой у каждой оплаты (как в v3). Без него
  // (или с uuid заказа на его месте) вторая оплата того же заказа слилась бы с
  // первой в книге как повтор: такого платежа не пишем — продавцу дело (12.4).
  const paymentNo =
    n.order_id != null && n.order_id !== "" && !uuid(n.order_id) ? n.order_id : null;
  // sum — в валюте формы; currency в уведомлении — валюта карты (форма в тенге,
  // карта РФ: currency=rub). Валюта платежа — валюта формы, карта — пометкой (13.7).
  const form = String(n.form_currency ?? "").toUpperCase();
  const card = String(n.currency ?? "").toUpperCase();
  const facts = paid(
    // Свой order_id формы Продамус возвращает как order_num; у заказа v4 это uuid.
    uuid(n.v4_order_id) ?? uuid(n.order_num),
    minorFromMajor(n.sum),
    form || card,
    paymentNo,
  );
  return facts && card && form && card !== form ? { ...facts, note: `картой ${card}` } : facts;
}

function kaspi(payload: unknown): V4Paid | null {
  const p = payload as { event?: string; invoice?: Record<string, unknown> };
  const inv = p.invoice ?? {};
  if (p.event !== "invoice.status_changed" || inv.status !== "paid") return null;
  const order = uuid(inv.v4_order_id) ?? uuid(inv.external_order_id);
  return paid(order, minorFromMajor(inv.amount), inv.currency ?? "KZT", inv.id);
}

function robokassa(payload: unknown): V4Paid | null {
  const n = payload as {
    v4_order_id?: unknown;
    amount_minor?: unknown;
    currency?: unknown;
    external_ref?: unknown;
  };
  const amount = typeof n.amount_minor === "number" ? Math.round(n.amount_minor) : null;
  return paid(
    uuid(n.v4_order_id),
    amount && amount > 0 ? amount : null,
    n.currency,
    n.external_ref,
  );
}

function nowpayments(payload: unknown): V4Paid | null {
  const n = payload as {
    payment_status?: string;
    order_id?: unknown;
    price_amount?: unknown;
    price_currency?: string;
    payment_id?: unknown;
  };
  if (String(n.payment_status ?? "").toLowerCase() !== "finished") return null;
  return paid(uuid(n.order_id), minorFromMajor(n.price_amount), n.price_currency, n.payment_id);
}

/** null — в книгу не писать: не заказ v4 или оплата ещё не прошла. */
export function v4PaidFacts(kind: Gateway, payload: unknown): V4Paid | null {
  if (!payload || typeof payload !== "object") return null;
  if (kind === "stripe") return stripe(payload);
  if (kind === "prodamus") return prodamus(payload);
  if (kind === "kaspi" || kind === "apipay") return kaspi(payload);
  if (kind === "nowpayments") return nowpayments(payload);
  if (kind === "robokassa") return robokassa(payload);
  return null;
}

export type V4Refund = { orderId: string; paymentRef: string; full: boolean };

/**
 * Шлюз сообщил о возврате денег по платежу заказа v4 (13.10). Kaspi (ApiPay):
 * `invoice.refunded`, полный — флаг is_fully_refunded; NOWPayments — статус
 * refunded (всегда весь платёж). null — это не возврат.
 */
export function v4RefundFacts(kind: Gateway, payload: unknown): V4Refund | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  if (kind === "kaspi" || kind === "apipay") {
    const inv = (p.invoice ?? {}) as Record<string, unknown>;
    if (p.event !== "invoice.refunded") return null;
    const orderId = uuid(inv.v4_order_id) ?? uuid(inv.external_order_id);
    const ref = inv.id == null ? "" : String(inv.id);
    return orderId && ref
      ? { orderId, paymentRef: ref, full: inv.is_fully_refunded === true }
      : null;
  }
  if (kind === "nowpayments") {
    if (String(p.payment_status ?? "").toLowerCase() !== "refunded") return null;
    const orderId = uuid(p.order_id);
    const ref = p.payment_id == null ? "" : String(p.payment_id);
    return orderId && ref ? { orderId, paymentRef: ref, full: true } : null;
  }
  return null;
}

/**
 * Шлюз сообщил об успешной оплате, независимо от того, разобрались ли сумма,
 * валюта и номер. Успех без фактов — деньги могли прийти, а книга пуста: такое
 * уведомление не молчит, продавцу открывается дело (13.2).
 */
export function v4PaymentSucceeded(kind: Gateway, payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const p = payload as Record<string, unknown>;
  if (kind === "stripe") {
    const s = (p.data as { object?: { object?: string; payment_status?: string } } | undefined)
      ?.object;
    return (
      (p.type === "checkout.session.completed" ||
        p.type === "checkout.session.async_payment_succeeded") &&
      s?.object === "checkout.session" &&
      s.payment_status === "paid"
    );
  }
  if (kind === "prodamus") return String(p.payment_status ?? "") === "success";
  if (kind === "kaspi" || kind === "apipay") {
    const inv = (p.invoice ?? {}) as Record<string, unknown>;
    return p.event === "invoice.status_changed" && inv.status === "paid";
  }
  if (kind === "nowpayments") return String(p.payment_status ?? "").toLowerCase() === "finished";
  // Robokassa шлёт ResultURL только об успешной оплате.
  if (kind === "robokassa") return true;
  return false;
}

/**
 * Уведомление относится к заказу v4 (в нём uuid заказа v4), независимо от статуса
 * оплаты. Нет — это заказ v3, открытый до переезда магазина: его оплату принимает
 * путь v3 (маршрут шлюза), а не книга v4 — иначе деньги покупателя не дошли бы до
 * заказа (разбор 06.12, дыра 9).
 */
export function refersToV4Order(kind: Gateway, payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const p = payload as Record<string, unknown>;
  if (kind === "stripe") {
    const s = (p.data as { object?: { metadata?: { v4_order_id?: unknown } | null } } | undefined)
      ?.object;
    return uuid(s?.metadata?.v4_order_id) !== null;
  }
  if (kind === "prodamus") return [p.v4_order_id, p.order_num, p.order_id].some((v) => uuid(v));
  if (kind === "kaspi" || kind === "apipay") {
    const inv = (p.invoice ?? {}) as Record<string, unknown>;
    return uuid(inv.v4_order_id) !== null || uuid(inv.external_order_id) !== null;
  }
  if (kind === "nowpayments") return uuid(p.order_id) !== null;
  if (kind === "robokassa") return uuid(p.v4_order_id) !== null;
  return false;
}
