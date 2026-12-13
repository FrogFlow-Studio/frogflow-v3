import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";

/**
 * Письмо покупателю сайта v4 через 3 часа без оплаты (155) — пара v3
 * `fulfillment-reminder:webReminders` (core/storefront/web-remind.ts). Кому писать,
 * решает база: заказ сайта старше 3 и моложе 20 часов, долг есть, чека на проверке
 * нет, у покупателя есть почта, письма ещё не было. Отметка ставится до отправки и
 * перечитывает заказ (оплаченный за проход письма не получит); выигравший пишет одно
 * письмо. Неудача остаётся в отметке и не повторяется: письмо могло дойти.
 */
export type WebUnpaid = {
  id: string;
  no: number;
  email: string;
  dueMinor: number;
  currency: string;
  createdAt: string;
  expiresAt: string;
};

/** Чем магазин пишет: готовит и отправляет письмо по заказу. */
export type WebRemindShop = {
  send: (order: WebUnpaid, hoursLeft: number) => Promise<{ ok: boolean; error?: string }>;
};

const PAGE = 50;

export async function remindV4WebOrders(
  db: V4Db,
  botId: string,
  shop: WebRemindShop,
  opts: { now: Date; deadline: number; clock?: () => number },
): Promise<{ sent: number; failed: number }> {
  const clock = opts.clock ?? Date.now;
  const out = { sent: 0, failed: 0 };
  const at = opts.now.toISOString();
  for (;;) {
    const rows = (
      await db.call("web_unpaid_mails", { p_bot_id: botId, p_now: at, p_limit: PAGE })
    )[0]?.web_unpaid_mails;
    if (!Array.isArray(rows)) throw serverFailure("v4.web_unpaid_mails: пустой ответ");
    let claimedAny = false;
    for (const r of rows as Record<string, unknown>[]) {
      if (clock() > opts.deadline) return out;
      const o: WebUnpaid = {
        id: String(r.id),
        no: Number(r.no),
        email: String(r.email ?? "").trim(),
        dueMinor: Number(r.due_minor),
        currency: String(r.currency),
        createdAt: String(r.created_at),
        expiresAt: String(r.expires_at),
      };
      if (!o.email) continue;
      const claimed = (
        await db.call("claim_order_mail", {
          p_bot_id: botId,
          p_order_id: o.id,
          p_kind: "unpaid",
          p_to: o.email,
          p_now: at,
        })
      )[0]?.claim_order_mail;
      if (claimed === undefined) throw serverFailure("v4.claim_order_mail: пустой ответ");
      if (claimed !== true) continue;
      claimedAny = true;
      const left = new Date(o.expiresAt).getTime() - opts.now.getTime();
      const hoursLeft = Math.max(1, Math.floor(left / 3600_000));
      const r2 = await shop
        .send(o, hoursLeft)
        .catch((e: unknown) => ({ ok: false, error: String((e as Error)?.message ?? e) }));
      if (r2.ok) {
        out.sent++;
        continue;
      }
      out.failed++;
      await db.call("order_mail_failed", {
        p_bot_id: botId,
        p_order_id: o.id,
        p_kind: "unpaid",
        p_error: r2.error ?? "",
      });
    }
    // Неполная порция — всё; ни одной отметки — та же порция пришла бы снова.
    if (rows.length < PAGE || !claimedAny) return out;
  }
}
