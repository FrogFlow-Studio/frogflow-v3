import type { TenantContext } from "@/core/tenant/resolve.server";
import { ACQUIRER_KEYS, acquirerInvoiceNo, type AcquirerKey } from "./spec/acquirers";
import type { BotSpec } from "./spec";

/**
 * Ссылки на оплату счёта конструктора через кассы владельца. Подключение, ключи и подписи те же,
 * что у заказов магазина (core/payments): второго набора касс у платформы нет.
 */
export type PayLink = { provider: AcquirerKey; url: string };

type Bill = {
  id: string;
  title: string;
  amount: number;
  currency: string;
  provider: string;
};

const wanted = (provider: string | undefined): readonly AcquirerKey[] => {
  const one = ACQUIRER_KEYS.find((k) => k === provider);
  return one ? [one] : ACQUIRER_KEYS;
};

/** Касса подключена и берёт эту валюту: ссылка на счёт. null — не подключена. */
async function linkMaker(
  ctx: TenantContext,
  key: AcquirerKey,
  currency: string,
): Promise<((b: Bill) => Promise<string>) | null> {
  const pay = await import("@/core/payments/payment");
  const username = ctx.tenant.settings.telegram?.username?.replace(/^@/, "");
  const back = username ? `https://t.me/${username}` : ctx.appUrl;
  const urlOf = (r: { ok: true; url: string } | { ok: false; error: string }) => {
    if (!r.ok) throw new Error(`${key}: ${r.error}`);
    return r.url;
  };
  switch (key) {
    case "kaspi_pay": {
      const cfg = await pay.kaspiApipayFor(ctx, currency);
      if (!cfg.ready) return null;
      const { createKaspiLink } = await import("@/core/payments/kaspi-apipay");
      return async (b) =>
        urlOf(
          await createKaspiLink(cfg, {
            orderId: acquirerInvoiceNo(b.id),
            amount: b.amount,
            description: b.title,
          }),
        );
    }
    case "robokassa": {
      const cfg = await pay.robokassaFor(ctx, currency);
      if (!cfg.ready) return null;
      const { buildPaymentUrl } = await import("@/core/payments/robokassa");
      return async (b) =>
        buildPaymentUrl(cfg, {
          outSum: b.amount,
          invId: acquirerInvoiceNo(b.id),
          description: b.title,
          botId: ctx.tenant.id,
        });
    }
    case "prodamus": {
      const cfg = await pay.prodamusFor(ctx, currency);
      if (!cfg.ready) return null;
      return async (b) => {
        const r = await pay.prodamusOrderUrl(ctx, cfg, {
          orderId: acquirerInvoiceNo(b.id),
          no: Number(b.id),
          due: b.amount,
          currency: b.currency,
          back,
          items: [b.title],
        });
        if (!r) throw new Error(`prodamus: не принимает ${b.currency}`);
        return r.url;
      };
    }
    case "stripe": {
      const cfg = await pay.stripeFor(ctx);
      if (!cfg.ready) return null;
      const { createCheckoutSession } = await import("@/core/payments/stripe");
      return async (b) =>
        urlOf(
          await createCheckoutSession(cfg, {
            amount: b.amount,
            currency: b.currency,
            orderId: acquirerInvoiceNo(b.id),
            botId: ctx.tenant.id,
            description: b.title,
            successUrl: back,
            cancelUrl: back,
          }),
        );
    }
    case "crypto": {
      const cfg = await pay.nowpaymentsFor(ctx);
      if (!cfg.ready) return null;
      const { createInvoice } = await import("@/core/payments/nowpayments");
      return async (b) =>
        urlOf(
          await createInvoice(cfg, {
            amount: b.amount,
            currency: b.currency,
            orderId: acquirerInvoiceNo(b.id),
            description: b.title,
            ipnUrl: `${ctx.appUrl}/api/nowpayments/${ctx.tenant.id}`,
            successUrl: back,
            cancelUrl: back,
          }),
        );
    }
  }
}

/**
 * Ссылки всех подходящих касс. Одна касса не ответила — остаются другие; не ответила ни одна —
 * ошибка: клиенту нечем платить.
 */
export async function payLinks(
  ctx: TenantContext,
  bill: Bill,
  onError: (e: unknown) => unknown,
): Promise<PayLink[]> {
  const settled = await Promise.allSettled(
    wanted(bill.provider).map(async (provider) => {
      const make = await linkMaker(ctx, provider, bill.currency);
      return make && { provider, url: await make(bill) };
    }),
  );
  const links = settled.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
  const failed = settled.flatMap((r) => (r.status === "rejected" ? [r.reason as unknown] : []));
  if (!links.length) throw failed[0] ?? new Error(`Нет кассы для оплаты в ${bill.currency}`);
  for (const e of failed) await onError(e);
  return links;
}

/** Какие кассы подключены: для настройки шага и проверки перед запуском. */
export async function readyAcquirers(ctx: TenantContext, currency: string): Promise<AcquirerKey[]> {
  const ready = await Promise.all(
    ACQUIRER_KEYS.map(async (k) => ((await linkMaker(ctx, k, currency)) ? k : null)),
  );
  return ready.filter((k) => k !== null);
}

/** Шаги со счётом, который оплатить будет нечем: касса не подключена или не берёт валюту. */
export async function paymentGaps(ctx: TenantContext, spec: BotSpec): Promise<string[]> {
  const gaps: string[] = [];
  const known = new Map<string, AcquirerKey[]>();
  for (const [id, step] of Object.entries(spec.steps)) {
    if (step.type !== "block" || step.block !== "pay.invoice") continue;
    const currency = String(step.params?.currency);
    if (currency === "XTR") continue;
    if (!known.has(currency)) known.set(currency, await readyAcquirers(ctx, currency));
    const ready = known.get(currency)!;
    if (!wanted(step.params?.provider as string | undefined).some((k) => ready.includes(k)))
      gaps.push(id);
  }
  return gaps;
}
