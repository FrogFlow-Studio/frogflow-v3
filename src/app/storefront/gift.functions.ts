import { SHOP_SLUG_RE } from "@/core/tenant/slug";
import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { shownError } from "@/lib/shown-error";
import type { Locale } from "@/core/i18n/locale";

/**
 * Покупка подарочного сертификата на витрине сайта (core/storefront/gift-order).
 * Те же ворота, что у оформления на сайте: модуль витрины, клиент v2,
 * оформление на сайте включено; сверху — продажа сертификатов включена
 * продавцом. Против ботов — та же задача для браузера и те же лимиты.
 * Страница заказа, оплата и чек — общие с обычным заказом (checkout.functions).
 *
 * Магазин на v4 (111, разбор 19.6): номиналы — его товары вида «сертификат»
 * (v4.gift_offers), заказ — обычный заказ v4 (placeWebOrder → placeOnV4).
 * Код приходит покупателю после оплаты; путь v3 (legacySalesOpen) ему закрыт.
 */
const slug = z.string().regex(SHOP_SLUG_RE);

async function shopT(ctx: { tenant: { settings: { default_locale?: Locale } } }) {
  const { storefrontT } = await import("@/app/i18n/storefront");
  return storefrontT(ctx.tenant.settings.default_locale ?? "ru");
}

async function secret() {
  const { env } = await import("@/config/env");
  return env().SESSION_SECRET;
}

async function giftCtx(s: string) {
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const { legacySalesOpen, storefrontOpen } = await import("@/core/storefront/access");
  const t = await resolveTenant({ by: "slug", value: s });
  if (!t || !storefrontOpen(t, "web_checkout")) throw notFound();
  const ctx = tenantContext(t);
  const { webCheckoutSettings } = await import("@/core/storefront/web-order");
  if (!ctx.tenant.modules.gift_certificates || !(await webCheckoutSettings(ctx)).enabled)
    throw notFound();
  // Магазин на v4: путь v3 закрыт (колбэк шлюза уходит в книгу v4), продаём товаром v4.
  if (!legacySalesOpen(t)) return { ctx, v4: true as const };
  const { giftSaleOpen } = await import("@/core/discounts/gift-sale");
  if (!giftSaleOpen(ctx)) throw notFound();
  return { ctx, v4: false as const };
}

async function v4Offers(ctx: { db: unknown; tenant: { id: string } }) {
  const { postgrestV4Db } = await import("@/v4/core/db");
  const { giftOffers } = await import("@/v4/seller/gifts");
  return giftOffers(postgrestV4Db(ctx.db as never), ctx.tenant.id);
}

/** Номиналы, страны оплаты в валюте сертификата и свежая задача для браузера. */
export const giftSaleInfoFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ slug }).parse(d))
  .handler(async ({ data }) => {
    let ctx;
    let v4 = false;
    try {
      ({ ctx, v4 } = await giftCtx(data.slug));
    } catch {
      return { open: false as const };
    }
    const { issueChallenge } = await import("@/app/signup/challenge");
    if (v4) {
      const offers = await v4Offers(ctx);
      const { listActivePaymentMethods } = await import("@/core/orders/orders");
      const methods = await listActivePaymentMethods(ctx);
      const countries = [...new Map(methods.map((m) => [m.country_code, m.country_name])).entries()]
        .filter(([code]) => Boolean(code))
        .map(([code, name]) => ({ code, name: name || code }));
      if (offers.length === 0 || countries.length === 0) return { open: false as const };
      return {
        open: true as const,
        amounts: offers.map((o) => o.priceMinor / 100),
        currency: offers[0]!.currency,
        offers: offers.map((o) => ({ id: o.id, title: o.title, amount: o.priceMinor / 100 })),
        countries,
        challenge: issueChallenge(await secret(), Date.now(), "checkout"),
      };
    }
    const { giftSaleSettings } = await import("@/core/discounts/gift-sale");
    const { giftSaleCountries } = await import("@/core/storefront/gift-order");
    const countries = await giftSaleCountries(ctx);
    if (countries.length === 0) return { open: false as const };
    const { amounts, currency } = giftSaleSettings(ctx);
    return {
      open: true as const,
      amounts,
      currency,
      countries,
      challenge: issueChallenge(await secret(), Date.now(), "checkout"),
    };
  });

const giftInput = z.object({
  slug,
  amount: z.number().positive(),
  /** Магазин на v4: выбранный товар-сертификат (v4.gift_offers). */
  productId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(64),
  email: z.string().max(254),
  phone: z.string().max(32).optional(),
  country: z.string().regex(/^[A-Z]{2}$/),
  /** Приманка для ботов: поле скрыто, человек его не заполняет. */
  website: z.string().max(0).optional(),
  challenge: z.string().max(200),
  answer: z.string().max(20),
});

export const giftCheckoutFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => giftInput.parse(d))
  .handler(async ({ data }) => {
    const { ctx, v4 } = await giftCtx(data.slug);
    const t = await shopT(ctx);
    if (ctx.tenant.status !== "active") throw shownError(t("layout.paused"));
    const { CHALLENGE_TOO_FAST, challengeNonce, verifyChallenge, POW_BITS } =
      await import("@/app/signup/challenge");
    const bad = verifyChallenge(
      await secret(),
      data.challenge,
      data.answer,
      Date.now(),
      POW_BITS,
      "checkout",
    );
    if (bad)
      throw shownError(
        t(bad === CHALLENGE_TOO_FAST ? "checkout.error.tooFast" : "checkout.error.refresh"),
      );
    const { normalizeEmail } = await import("@/core/storefront/web-order");
    const email = normalizeEmail(data.email);
    if (!email) throw shownError(t("checkout.error.email"));
    const { clientIp } = await import("@/app/auth/login-guard.server");
    const { claimCheckoutChallenge, takeWeb } = await import("@/core/storefront/checkout-guard");
    if (
      !(await takeWeb(ctx, "checkoutIp", clientIp() ?? "unknown")) ||
      !(await takeWeb(ctx, "checkoutEmail", email))
    )
      throw shownError(t("error.tooManyRequests"));
    const claimed = await claimCheckoutChallenge(ctx, challengeNonce(data.challenge)!);
    if (claimed === "used") throw shownError(t("checkout.error.refresh"));
    if (claimed === "failed") throw shownError(t("checkout.error.failed"));

    const { normalizePhone } = await import("@/channels/telegram/copy");
    const { webCustomer, orderAccessToken } = await import("@/core/storefront/web-order");
    const { placeGiftOrder } = await import("@/core/storefront/gift-order");
    const phone = data.phone?.trim() ? normalizePhone(data.phone) : null;
    const customer = await webCustomer(ctx, { email, name: data.name, phone });
    if (v4) {
      const offer = (await v4Offers(ctx)).find((o) => o.id === data.productId);
      if (!offer) throw shownError(t("gift.error.amount"));
      const { isV4WebOrder, placeWebOrder } = await import("@/core/storefront/web-place");
      const placed = await placeWebOrder(
        ctx,
        customer,
        [{ product_id: offer.id, quantity: 1 }],
        data.country,
        {
          contact: { name: data.name, phone },
          claimId: challengeNonce(data.challenge) ?? undefined,
        },
      );
      if (!isV4WebOrder(placed)) throw shownError(t("checkout.error.failed"));
      return { via: "v4" as const, no: placed.no };
    }
    const r = await placeGiftOrder(ctx, customer, data.amount, data.country, {
      name: data.name,
      phone,
    });
    if (!r.ok) {
      switch (r.reason) {
        case "amount":
          throw shownError(t("gift.error.amount"));
        case "country_unavailable":
          throw shownError(t("checkout.error.country"));
        case "busy":
          throw shownError(t("error.tooManyRequests"));
        case "closed":
          throw notFound();
        default:
          throw shownError(t("checkout.error.failed"));
      }
    }
    return { id: r.order.id, t: orderAccessToken(await secret(), ctx.tenant.id, r.order.id) };
  });
