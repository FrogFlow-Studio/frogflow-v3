import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../db";
import { closeOrder, recordPayment, refund } from "./money";

/**
 * Действия продавца по заказу v4 (находка 14.12, как в панели v3): отменить
 * неоплаченный заказ, принять оплату вручную (наличные, перевод мимо бота) и
 * оформить возврат с выбором «товар на склад». Деньги — только записью в книге
 * v4 с суммой и ключом (CLAUDE.md «Деньги видны в журнале»): шлюз этим не
 * зовётся, деньги покупателю продавец возвращает сам.
 *
 * «Один раз»: close_order — условная запись по статусу open; оплата и возврат —
 * по ключу клика (`panel:<key>`), повтор с тем же ключом даёт ту же запись;
 * склад — событие «restock» один раз на заказ (162).
 */

export type SellerOrderRefusal =
  | "order_not_found"
  | "already"
  | "reason_required"
  | "refund_first"
  | "amount_not_positive"
  | "nothing_due"
  | "exceeds_due"
  | "refund_exceeds_paid"
  | "order_closed";

export type SellerOrderOutcome<T = true> =
  { ok: true; value: T } | { ok: false; code: SellerOrderRefusal };

export type SellerOrderState = {
  status: string;
  currency: string;
  paidMinor: number;
  dueMinor: number;
  refunded: boolean;
  restocked: boolean;
};

/** Статус и деньги заказа для кнопок панели (162). null — заказа нет. */
export async function sellerOrderState(
  db: V4Db,
  botId: string,
  orderId: string,
): Promise<SellerOrderState | null> {
  const r = (await db.call("seller_order_state", { p_bot_id: botId, p_order_id: orderId }))[0]
    ?.seller_order_state as Record<string, unknown> | null | undefined;
  if (!r) return null;
  return {
    status: String(r.status),
    currency: String(r.currency),
    paidMinor: Number(r.paid_minor),
    dueMinor: Number(r.due_minor),
    refunded: Boolean(r.refunded),
    restocked: Boolean(r.restocked),
  };
}

const closed = (s: SellerOrderState) => s.status === "cancelled" || s.status === "expired";

const REASON_MAX = 500;
const clean = (s: string) => s.trim().slice(0, REASON_MAX);

/** Отменить заказ. Оплаченное сначала возвращается: деньги не пропадают из книги. */
export async function sellerCancelOrder(
  db: V4Db,
  input: { botId: string; orderId: string; reason: string; by: string },
): Promise<SellerOrderOutcome> {
  const reason = clean(input.reason);
  if (!reason) return { ok: false, code: "reason_required" };
  const state = await sellerOrderState(db, input.botId, input.orderId);
  if (!state) return { ok: false, code: "order_not_found" };
  if (state.status !== "open") return { ok: false, code: "already" };
  if (state.paidMinor > 0) return { ok: false, code: "refund_first" };
  const r = await closeOrder(db, {
    botId: input.botId,
    orderId: input.orderId,
    status: "cancelled",
    reason,
    by: input.by,
  });
  if (!r.ok) {
    if (r.code === "order_not_found" || r.code === "reason_required")
      return { ok: false, code: r.code };
    throw serverFailure(`v4 sellerCancelOrder: close_order отказ ${r.code}`);
  }
  return r.value ? { ok: true, value: true } : { ok: false, code: "already" };
}

export type ManualPayment = { becamePaid: boolean; dueMinor: number };

/**
 * Принять оплату вручную в валюте заказа. Отменённый или истёкший заказ и
 * оплаченный полностью не принимают: лишнее пришлось бы возвращать.
 */
export async function sellerRecordPayment(
  db: V4Db,
  input: {
    botId: string;
    orderId: string;
    amountMinor: number;
    key: string;
    by: string;
    note?: string;
  },
): Promise<SellerOrderOutcome<ManualPayment>> {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)
    return { ok: false, code: "amount_not_positive" };
  const state = await sellerOrderState(db, input.botId, input.orderId);
  if (!state) return { ok: false, code: "order_not_found" };
  if (closed(state)) return { ok: false, code: "order_closed" };
  if (state.dueMinor <= 0) return { ok: false, code: "nothing_due" };
  if (input.amountMinor > state.dueMinor) return { ok: false, code: "exceeds_due" };
  const r = await recordPayment(db, {
    botId: input.botId,
    orderId: input.orderId,
    amountMinor: input.amountMinor,
    currency: state.currency,
    method: "manual",
    externalRef: `panel:${input.key}`,
    by: input.by,
    ...(input.note?.trim() ? { note: clean(input.note) } : {}),
  });
  if (!r.ok) {
    if (r.code === "order_not_found" || r.code === "amount_not_positive")
      return { ok: false, code: r.code };
    throw serverFailure(`v4 sellerRecordPayment: record_payment отказ ${r.code}`);
  }
  const after = await sellerOrderState(db, input.botId, input.orderId);
  return {
    ok: true,
    value: { becamePaid: r.value.becamePaid, dueMinor: after ? after.dueMinor : 0 },
  };
}

export type ManualRefund = { entryId: number; restocked: boolean; full: boolean };

/**
 * Возврат: запись в книге (баллы, промокод и сертификат при полном — 161, 162) и,
 * если продавец отметил, товар заказа на склад.
 */
export async function sellerRefund(
  db: V4Db,
  input: {
    botId: string;
    orderId: string;
    amountMinor: number;
    reason: string;
    key: string;
    restock: boolean;
    by: string;
  },
): Promise<SellerOrderOutcome<ManualRefund>> {
  const reason = clean(input.reason);
  if (!reason) return { ok: false, code: "reason_required" };
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)
    return { ok: false, code: "amount_not_positive" };
  const r = await refund(db, {
    botId: input.botId,
    orderId: input.orderId,
    amountMinor: input.amountMinor,
    reason,
    externalRef: `panel:${input.key}`,
    by: input.by,
  });
  if (!r.ok) {
    if (
      r.code === "order_not_found" ||
      r.code === "reason_required" ||
      r.code === "amount_not_positive" ||
      r.code === "refund_exceeds_paid"
    )
      return { ok: false, code: r.code };
    throw serverFailure(`v4 sellerRefund: refund отказ ${r.code}`);
  }
  let restocked = false;
  if (input.restock) {
    const rows = await db.call("restock_order", {
      p_bot_id: input.botId,
      p_order_id: input.orderId,
      p_created_by: input.by,
    });
    restocked = Boolean(rows[0]?.restock_order);
  }
  const after = await sellerOrderState(db, input.botId, input.orderId);
  return {
    ok: true,
    value: { entryId: r.value, restocked, full: after ? after.paidMinor <= 0 : false },
  };
}
