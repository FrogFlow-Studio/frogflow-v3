import { env } from "@/config/env";
import { builderDb } from "@/core/builder/db";
import { INVOICES } from "@/core/builder/engine/blocks/pay";
import { loadSpec } from "@/core/builder/live.server";
import type { AcquirerKey } from "@/core/builder/spec/acquirers";
import { builderStore } from "@/core/builder/store.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { reportError } from "@/lib/errors";
import { serverFailure } from "@/lib/server-failure";
import { telegramApi } from "../api";
import { builderMoney } from "./handle.server";

/** Что касса сообщила о счёте. Суммы нет — касса подтвердила ровно выставленную. */
export type AcquirerNews = {
  provider: AcquirerKey;
  /** Номер платежа у кассы: по нему повтор уведомления узнаётся как повтор. */
  paymentId: string;
  amount?: number;
  currency?: string;
  partial?: true;
  note?: string;
  refunded?: true;
};

/**
 * Уведомление кассы об оплате счёта конструктора. Подпись уже проверил маршрут кассы. Сумму со
 * счётом сверяет движок: не та попадает в журнал и к продавцу, но «оплачено» не ставит.
 * read получает сумму счёта и отвечает, что случилось; null — ничего важного.
 * "retry" — не записалось: касса должна прислать ещё раз.
 */
export async function acquirerNews(
  ctx: TenantContext,
  invoice: string,
  read: (bill: { amount: number; currency: string }) => AcquirerNews | null,
): Promise<"ok" | "unknown" | "retry"> {
  let what: string | undefined;
  try {
    const store = builderStore(ctx);
    const row = (await store.findRows(INVOICES, invoice))[0];
    if (!row) return "unknown";
    const bill = { amount: Number(row.amount), currency: String(row.currency) };
    const news = read(bill);
    if (!news) return "ok";
    what = news.paymentId;
    const version = await versionOf(ctx);
    const api = telegramApi(ctx.secrets.telegramToken(), env().TELEGRAM_API_BASE);
    const { provider, paymentId, refunded, ...rest } = news;
    const base = { chatId: String(row.chat_id), provider, paymentId };
    if (!refunded) {
      await builderMoney(ctx, api, version, {
        kind: "payment",
        ...base,
        ...bill,
        ...rest,
        invoiceId: invoice,
      });
      return "ok";
    }
    const table = (await loadSpec(ctx, version)).payments?.table;
    const paid = table
      ? (await store.findRows(table, paymentId)).find((r) => r.provider === provider)
      : undefined;
    const was = Number(paid?.refunded ?? 0);
    const amount = Math.round((Number(paid?.amount ?? 0) - was) * 100) / 100;
    if (amount > 0)
      await builderMoney(ctx, api, version, {
        kind: "refund",
        ...base,
        amount,
        was,
        by: provider,
      });
    return "ok";
  } catch (e) {
    await reportError(e, {
      where: "builder.acquirer",
      botId: ctx.tenant.id,
      extra: { invoice, ...(what ? { paymentId: what } : {}) },
    });
    return "retry";
  }
}

/** Отвечающая версия, а если бот снят с работы, последняя: деньги клиента учесть нужно всегда. */
export async function versionOf(ctx: TenantContext): Promise<number> {
  const live = ctx.tenant.settings.builder?.live_version;
  if (live) return live;
  const { data, error } = await builderDb(ctx.db)
    .from("versions")
    .select("version")
    .eq("bot_id", ctx.tenant.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw serverFailure(`Конструктор, версии: ${error.message}`);
  if (!data) throw serverFailure("Конструктор: оплата без единой версии бота");
  return Number(data.version);
}

/** Частичный возврат: сколько вернули, касса не говорит, поэтому журнал поправит продавец. */
export async function partRefundNote(
  ctx: TenantContext,
  invoice: string,
  paymentId: string,
): Promise<void> {
  const { notifyAdminsHtml } = await import("../notify");
  await notifyAdminsHtml(
    ctx,
    `⚠️ Kaspi (ApiPay): частичный возврат по счёту №${invoice} (платёж ${paymentId}). Проверьте сумму в кабинете ApiPay и отметьте возврат в разделе «Данные».`,
    { kind: "delivery_failure" },
  ).catch((e) => reportError(e, { where: "builder.partRefund", botId: ctx.tenant.id }));
}
