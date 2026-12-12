import { serverFailure } from "@/lib/server-failure";
import { closeCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { decideReceipt, orderMoney } from "../core/money/money";
import { CASE_CARDS, today, type CaseAction } from "./screens";

/**
 * Кнопки дел на «Сегодня (v4)», которые меняют данные v4 здесь же. Остальные —
 * переходы (`caseLinkOf`): «открыть заказ», «способы оплаты», «проверить канал»;
 * «ответить покупателю» — поле ответа под делом. «Пополнить» ИИ-баланс панель не
 * показывает, пока ИИ магазина v4 выключен: текст не обещает больше кода (CLAUDE.md).
 *
 * «Один раз» обеспечивает SQL: close_case и decide_receipt — условные записи
 * (status = 'open' / 'waiting'), второй клик получает already.
 */

export const PANEL_ACTIONS = [
  "receipt_accept",
  "receipt_reject",
  "return_to_bot",
  "close_case",
  "retry_delivery",
] as const satisfies readonly CaseAction[];
export type PanelAction = (typeof PANEL_ACTIONS)[number];

export const isPanelAction = (a: CaseAction): a is PanelAction =>
  (PANEL_ACTIONS as readonly string[]).includes(a);

export type ActionOutcome =
  | { ok: true; becamePaid?: boolean; queued?: true }
  | {
      ok: false;
      code:
        | "case_not_found"
        | "not_allowed"
        | "already"
        | "reason_required"
        | "nothing_due"
        | "order_not_found"
        | "no_access";
    };

const NOTES: Record<"close_case" | "return_to_bot", string> = {
  close_case: "Закрыто продавцом в панели",
  return_to_bot: "Возвращено боту продавцом",
};

/** Выполнить действие по открытому делу магазина `botId`. */
export async function caseAction(
  db: V4Db,
  input: { botId: string; caseId: string; action: PanelAction; by: string; reason?: string },
): Promise<ActionOutcome> {
  const card = (await today(db, input.botId)).cards.find((c) => c.id === input.caseId);
  // Закрытое дело в «Сегодня» не попадает: второй клик по уже сделанному — already.
  if (!card) return { ok: false, code: "case_not_found" };
  const def = CASE_CARDS[card.kind];
  if (input.action !== def.primary && input.action !== def.secondary)
    return { ok: false, code: "not_allowed" };

  if (input.action === "close_case" || input.action === "return_to_bot") {
    const r = await closeCase(db, {
      botId: input.botId,
      caseId: card.id,
      note: NOTES[input.action],
      by: input.by,
    });
    if (!r.ok) throw serverFailure(`v4 caseAction: close_case отказ ${r.code}`);
    return r.value ? { ok: true } : { ok: false, code: "already" };
  }

  if (input.action === "retry_delivery") {
    // «Отправить снова» (112): условная запись — задача по неудачной попытке.
    const rows = await db.call("retry_delivery", {
      p_bot_id: input.botId,
      p_case_id: card.id,
      p_by: input.by,
    });
    const r = rows[0]?.retry_delivery;
    if (r === "queued") return { ok: true, queued: true };
    if (r === "already") return { ok: false, code: "already" };
    if (r === "not_found") return { ok: false, code: "case_not_found" };
    if (r === "no_access") return { ok: false, code: "no_access" };
    throw serverFailure(`v4 caseAction: retry_delivery ответ ${String(r)}`);
  }

  if (!card.receiptId || !card.orderId) return { ok: false, code: "not_allowed" };
  if (input.action === "receipt_reject") {
    const reason = input.reason?.trim();
    if (!reason) return { ok: false, code: "reason_required" };
    const r = await decideReceipt(db, {
      botId: input.botId,
      receiptId: card.receiptId,
      accept: false,
      reason,
      by: input.by,
    });
    if (!r.ok) throw serverFailure(`v4 caseAction: decide_receipt отказ ${r.code}`);
    return r.value.decided ? { ok: true } : { ok: false, code: "already" };
  }

  // «Деньги пришли»: принимаем ровно остаток к оплате. Сумму пишет книга
  // платежом с ключом receipt:<id> и событием в истории заказа (002-money).
  const money = await orderMoney(db, input.botId, card.orderId);
  if (!money) return { ok: false, code: "order_not_found" };
  const due = money.dueMinor;
  if (!(due > 0)) return { ok: false, code: "nothing_due" };
  const r = await decideReceipt(db, {
    botId: input.botId,
    receiptId: card.receiptId,
    accept: true,
    amountMinor: due,
    by: input.by,
  });
  if (!r.ok) throw serverFailure(`v4 caseAction: decide_receipt отказ ${r.code}`);
  return r.value.decided
    ? { ok: true, becamePaid: r.value.becamePaid }
    : { ok: false, code: "already" };
}

/** Переход вместо действия: кнопка дела ведёт на страницу, где это делают. */
export type CaseLink = {
  to: "/admin/v4-orders" | "/admin/v4-today" | "/admin/settings";
  hash?: string;
};

/**
 * Куда ведёт кнопка дела, которая сама ничего не меняет. null — кнопки нет.
 * Реквизиты меняет владелец, каналы — владелец и администратор (сервер проверяет
 * сам): остальным такой кнопки нет.
 */
export function caseLinkOf(action: CaseAction, role: string): CaseLink | null {
  const settings = role === "owner" || role === "admin";
  switch (action) {
    case "open_order":
      return { to: "/admin/v4-orders" };
    case "payment_settings":
      return role === "owner" ? { to: "/admin/v4-today", hash: "methods" } : null;
    case "check_channel":
      return settings ? { to: "/admin/settings" } : null;
    default:
      return null;
  }
}

/** Есть ли магазин в v4. Под ролью арендатора — только свой (RLS, 010-panel.sql). */
export async function shopReady(db: V4Db, botId: string): Promise<boolean> {
  return Boolean((await db.call("shop_ready", { p_bot_id: botId }))[0]?.shop_ready);
}
