import type { TenantContext } from "@/core/tenant/resolve.server";
import type { KaspiApipayConfig } from "@/core/payments/kaspi-apipay";
import type { NowPaymentsConfig } from "@/core/payments/nowpayments";
import type { ProdamusConfig } from "@/core/payments/prodamus";
import type { RobokassaConfig } from "@/core/payments/robokassa";
import type { StripeConfig } from "@/core/payments/stripe";
import type { PayLinker } from "./shop-turn";
import { starsInvoiceLink, type StarsFor } from "./stars";

/**
 * Ссылка шлюза на оплату заказа v4 из настроек продавца. Колбэк шлюза
 * приходит в тот же маршрут, что у v3, и для магазина v4 идёт в
 * handleV4Gateway: заказ v4 узнаётся по uuid (Kaspi — external_order_id,
 * Продамус — order_num, Robokassa — Shp_v4order). Шлюз не настроен или не
 * принимает валюту заказа — null: карточка скажет нажать «Человек».
 *
 * Robokassa: InvId — номер заказа v4 со сдвигом на миллиард, чтобы не совпасть
 * с номерами заказов v3 того же продавца (их InvId — id заказа v3).
 */

export const ROBOKASSA_V4_INV_OFFSET = 1_000_000_000;

type Ready<T> = ({ ready: true } & T) | { ready: false };

export type PayLinkDeps = {
  robokassa: (currency: string) => Promise<Ready<RobokassaConfig>>;
  prodamus: (currency: string) => Promise<Ready<ProdamusConfig>>;
  kaspi: (currency: string) => Promise<Ready<KaspiApipayConfig>>;
  stripe?: () => Promise<Ready<StripeConfig>>;
  nowpayments?: () => Promise<Ready<NowPaymentsConfig>>;
  /** Счёт в звёздах Telegram (только чат Telegram, модуль telegram_stars, 114). */
  stars?: (order: {
    orderId: string;
    no: number;
    dueMinor: number;
    currency: string;
  }) => Promise<string | null>;
  /** Страница оплаты со списком шлюзов (116): ссылка по заказу. */
  page?: (order: { orderId: string }) => string;
  fetch?: typeof fetch;
};

export function payLinker(
  ctx: Pick<TenantContext, "appUrl"> & { tenant: { id: string } },
  deps: PayLinkDeps,
): PayLinker {
  const botId = ctx.tenant.id;
  return async (order) => {
    const amount = order.dueMinor / 100;
    if (!(amount > 0)) return null;
    const description = `№${order.no}`;
    if (order.kind === "stars") return deps.stars ? deps.stars(order) : null;
    if (order.kind === "online") return deps.page ? deps.page(order) : null;
    if (order.kind === "robokassa") {
      const rk = await deps.robokassa(order.currency);
      if (!rk.ready) return null;
      const { buildPaymentUrl } = await import("@/core/payments/robokassa");
      return buildPaymentUrl(rk, {
        outSum: amount,
        invId: ROBOKASSA_V4_INV_OFFSET + order.no,
        description,
        botId,
        shp: { Shp_v4order: order.orderId },
      });
    }
    if (order.kind === "prodamus") {
      const cfg = await deps.prodamus(order.currency);
      if (!cfg.ready) return null;
      const { buildProdamusLink, prodamusCharge } = await import("@/core/payments/prodamus");
      // Только в валюте заказа: книга v4 сверяет валюту платежа с заказом.
      const charge = prodamusCharge(cfg, amount, order.currency);
      if (!charge || charge.currency !== order.currency.toUpperCase()) return null;
      const back = ctx.appUrl;
      return buildProdamusLink(cfg, {
        amount: charge.amount,
        orderId: order.no,
        ref: order.orderId,
        description,
        notifyUrl: `${ctx.appUrl}/api/prodamus/${botId}`,
        successUrl: back,
        returnUrl: back,
      });
    }
    if (order.kind === "apipay" || order.kind === "kaspi") {
      const cfg = await deps.kaspi(order.currency);
      if (!cfg.ready) return null;
      const { createKaspiLink } = await import("@/core/payments/kaspi-apipay");
      const link = await createKaspiLink(
        cfg,
        { orderId: order.no, amount, description, ref: order.orderId },
        deps.fetch,
      );
      return link.ok ? link.url : null;
    }
    if (order.kind === "stripe") {
      const cfg = await deps.stripe?.();
      if (!cfg?.ready) return null;
      const { createCheckoutSession } = await import("@/core/payments/stripe");
      const session = await createCheckoutSession(
        cfg,
        {
          amount,
          currency: order.currency,
          orderId: order.no,
          botId,
          description,
          successUrl: ctx.appUrl,
          cancelUrl: ctx.appUrl,
          v4OrderId: order.orderId,
        },
        deps.fetch,
      );
      return session.ok ? session.url : null;
    }
    if (order.kind === "nowpayments") {
      const cfg = await deps.nowpayments?.();
      if (!cfg?.ready) return null;
      const { createInvoice } = await import("@/core/payments/nowpayments");
      const invoice = await createInvoice(
        cfg,
        {
          amount,
          currency: order.currency,
          orderId: order.orderId,
          description,
          ipnUrl: `${ctx.appUrl}/api/nowpayments/${botId}`,
          successUrl: ctx.appUrl,
          cancelUrl: ctx.appUrl,
        },
        deps.fetch,
      );
      return invoice.ok ? invoice.url : null;
    }
    return null;
  };
}

/** Звёзды за долг заказа v4 по курсу продавца (как v3, core/payments/stars). */
export function v4StarsFor(ctx: TenantContext): StarsFor {
  return async (dueMinor, currency) => {
    if (!ctx.tenant.modules.telegram_stars) return null;
    const { starsForOrder } = await import("@/core/payments/stars");
    return starsForOrder(ctx, dueMinor / 100, currency);
  };
}

/** Счёт в звёздах для чата Telegram покупателя: createInvoiceLink, одна попытка. */
function starsLinker(ctx: TenantContext, chatId: string) {
  return async (order: { orderId: string; no: number; dueMinor: number; currency: string }) => {
    let token = "";
    try {
      token = ctx.secrets.telegramToken();
    } catch {
      return null;
    }
    if (!token) return null;
    const { telegramApi } = await import("@/channels/telegram/api");
    const { env } = await import("@/config/env");
    const api = telegramApi(token, env().TELEGRAM_API_BASE);
    return starsInvoiceLink({ ...order, chatId }, v4StarsFor(ctx), async (params) => {
      const r = await api.call<string>("createInvoiceLink", params);
      return r.ok && typeof r.result === "string" ? r.result : null;
    });
  };
}

/**
 * Ссылки по настройкам продавца (ключи шлюзов читает core/payments/payment).
 * telegramChat — чат покупателя в Telegram: только там есть счёт в звёздах.
 */
export async function v4PayLinker(ctx: TenantContext, telegramChat?: string): Promise<PayLinker> {
  const pay = await import("@/core/payments/payment");
  const { env } = await import("@/config/env");
  const { payPageUrl } = await import("./pay-page");
  const secret = env().SESSION_SECRET;
  return payLinker(ctx, {
    ...(telegramChat ? { stars: starsLinker(ctx, telegramChat) } : {}),
    page: (order) => payPageUrl(ctx.appUrl, secret, ctx.tenant.id, order.orderId),
    robokassa: (c) => pay.robokassaFor(ctx, c) as Promise<Ready<RobokassaConfig>>,
    prodamus: (c) => pay.prodamusFor(ctx, c) as Promise<Ready<ProdamusConfig>>,
    kaspi: (c) => pay.kaspiApipayFor(ctx, c) as Promise<Ready<KaspiApipayConfig>>,
    stripe: () => pay.stripeFor(ctx) as Promise<Ready<StripeConfig>>,
    nowpayments: () => pay.nowpaymentsFor(ctx) as Promise<Ready<NowPaymentsConfig>>,
  });
}

/** Ключи шлюза этого способа в настройках магазина есть и он включён (разбор 36.1). */
export function v4GatewayReady(ctx: TenantContext): (kind: string) => Promise<boolean> {
  return async (kind) => {
    const pay = await import("@/core/payments/payment");
    if (kind === "robokassa") return (await pay.robokassaFor(ctx)).ready;
    if (kind === "prodamus") return (await pay.prodamusFor(ctx)).ready;
    if (kind === "apipay" || kind === "kaspi") return (await pay.kaspiApipayFor(ctx)).ready;
    if (kind === "stripe") return (await pay.stripeFor(ctx)).ready;
    if (kind === "nowpayments") return (await pay.nowpaymentsFor(ctx)).ready;
    if (kind === "stars") {
      const { starsRate } = await import("@/core/payments/stars");
      return (await starsRate(ctx)) !== null;
    }
    return false;
  };
}
