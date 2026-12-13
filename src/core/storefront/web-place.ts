import type { TenantContext } from "@/core/tenant/resolve.server";
import { type Customer } from "@/core/customers/customers";
import { clearCart, listCart } from "@/core/cart/cart";
import { importItems, type HandoffItem } from "./handoff";
import {
  resolveWebFulfillment,
  type WebFulfillmentCheck,
  type WebFulfillmentRequest,
} from "./web-fulfillment";
import {
  deliverOrder,
  placeOrder,
  type DeliverResult,
  type MaterialSender,
  type PlaceOrderResult,
} from "@/core/orders/orders";
import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "@/v4/core/db";
import type { HandoverFacts } from "@/v4/channels/shop-hook";
import { laneOf } from "@/core/tenant/directory";
import { isClosedDay, nextOpenDay, type ClosedRules } from "@/core/fulfillment/closed-days";

/** Оформление и выдача заказа с сайта. */

/**
 * Потолок штук одной позиции в заказе с сайта: оформляет его кто угодно,
 * и без потолка один запрос списал бы со склада всё. Больше — через бота
 * или продавца.
 */
export const WEB_MAX_QTY = 5;

export type WebPlaceResult =
  | PlaceOrderResult
  | { ok: true; via: "v4"; orderId: string; no: number }
  | { ok: false; reason: "nothing_imported" | "too_many" | "gift_unavailable" }
  | { ok: false; reason: "promo_invalid" | "promo_used" | "gift_invalid" | "out_of_stock" }
  | Extract<WebFulfillmentCheck, { ok: false }>;

export function isV4WebOrder(
  r: WebPlaceResult,
): r is { ok: true; via: "v4"; orderId: string; no: number } {
  return r.ok === true && "via" in r && r.via === "v4";
}

/**
 * Корзина с сайта → заказ. Корзина покупателя в базе сначала очищается:
 * на сайте он видит только то, что сейчас в браузере. Для физических
 * товаров способ получения, дата и адрес проверяются по корзине в базе
 * (срок изготовления её товаров) до placeOrder.
 */
export async function placeWebOrder(
  ctx: TenantContext,
  customer: Customer,
  items: HandoffItem[],
  countryCode: string,
  opts: {
    fulfillment?: WebFulfillmentRequest | null;
    /** Контакты, введённые в этом оформлении: в заказ, а не в покупателя. */
    contact?: { name: string; phone: string | null };
    /**
     * Промокод и подарочный сертификат — те же, что в боте (модули coupons и
     * gift_certificates, проверка и списание в placeOrder). Баллы на сайте не
     * списываются: почту никто не подтверждает, и, введя чужую, можно было бы
     * потратить чужие баллы.
     */
    promoCode?: string | null;
    giftCode?: string | null;
    /** «Это подарок» (модуль bundles): получатель и открытка. */
    gift?: { recipient: string; message: string } | null;
    /** Подарочная упаковка к подарку (core/orders/gift-wrap). */
    giftWrap?: boolean;
    /** Ключ нажатия «оформить». Повтор той же заявки не создаёт второй заказ. */
    claimId?: string;
  } = {},
): Promise<WebPlaceResult> {
  if (laneOf(ctx.tenant.settings.served_by) === "v4") {
    // Ядро витрины не тянет модуль панели (разбор 06.12, 19.8): клиент v4 — здесь же.
    const { postgrestV4Db } = await import("@/v4/core/db");
    const db = postgrestV4Db(ctx.db);
    // Код сертификата — только с модулем gift_certificates, как у v3 (без модуля не смотрим).
    return placeOnV4(
      db,
      ctx.tenant.id,
      customer.userKey,
      items,
      countryCode,
      {
        ...opts,
        giftCode: ctx.tenant.modules.gift_certificates ? opts.giftCode : null,
        email: customer.email,
      },
      await v4Handover(ctx, db, items),
    );
  }
  if (items.some((it) => Number(it.quantity) > WEB_MAX_QTY))
    return { ok: false, reason: "too_many" };
  // Покупатель из бота (вошёл через Telegram): его корзина в боте — не
  // корзина сайта. Откладываем её и возвращаем после оформления.
  const botCart = customer.userKey.startsWith("web_") ? null : await takeBotCart(ctx, customer);
  try {
    return await placeFromCart(ctx, customer, items, countryCode, opts);
  } finally {
    if (botCart) await restoreBotCart(ctx, customer, botCart);
  }
}

/** Выдача магазина v4 для заказа с сайта: есть ли в корзине вещи и что разрешено продавцом. */
export type V4WebHandover = {
  physical: boolean;
  facts: HandoverFacts;
  rules: ClosedRules;
  /** Слоты получения из настроек магазина (как в v3); пусто — только дата. */
  slots: string[];
};

async function v4Handover(
  ctx: TenantContext,
  db: V4Db,
  items: HandoffItem[],
): Promise<V4WebHandover | null> {
  const { v4StoreRows } = await import("./v4-catalog");
  const ids = new Set(cartProductIds(items));
  if (ids.size === 0) return null;
  const physical = (await v4StoreRows(db, ctx.tenant.id)).some((r) => ids.has(r.id) && r.physical);
  if (!physical) return null;
  const [{ handoverFacts }, { closedRules }, { fulfillmentSlots }] = await Promise.all([
    import("@/v4/channels/shop-config.server"),
    import("@/core/fulfillment/closed-days"),
    import("@/core/fulfillment/slots"),
  ]);
  const [facts, rules, slots] = await Promise.all([
    handoverFacts(ctx),
    closedRules(ctx),
    fulfillmentSlots(ctx),
  ]);
  return { physical, facts, rules, slots };
}

export type V4Fulfillment = {
  on: string;
  zone: string | null;
  address: string | null;
  slot: string | null;
  note: string | null;
};

/**
 * Способ, дата, слот, зона и адрес заказа с сайта для магазина v4 — те же правила,
 * что у формы v3 (resolveWebFulfillment): вид получения разрешён продавцом, дата не
 * раньше сегодняшней и не в нерабочий день, слот из списка, для доставки — адрес и
 * зона из списка. Срок изготовления товаров проверяет база (`set_fulfillment`).
 */
export function checkV4Handover(
  req: WebFulfillmentRequest | null | undefined,
  h: V4WebHandover,
): { ok: true; value: V4Fulfillment } | Extract<WebFulfillmentCheck, { ok: false }> {
  if (!req) return { ok: false, reason: "missing" };
  if (req.type === "pickup" ? !h.facts.pickup : !h.facts.delivery)
    return { ok: false, reason: "type" };
  if (!validIsoDate(req.date)) return { ok: false, reason: "date" };
  if (req.date < h.facts.today) return { ok: false, reason: "date_early", minDate: h.facts.today };
  if (isClosedDay(req.date, h.rules))
    return { ok: false, reason: "date_closed", nextDate: nextOpenDay(req.date, h.rules) };
  const slot = req.slot?.trim() || null;
  if (h.slots.length && !h.slots.includes(slot ?? "")) return { ok: false, reason: "slot" };
  const note = req.note?.trim().slice(0, 500) || null;
  const value = { on: req.date, slot: h.slots.length ? slot : null, note };
  if (req.type === "pickup") return { ok: true, value: { ...value, zone: null, address: null } };
  const address = req.address?.trim().slice(0, 500) ?? "";
  if (!address) return { ok: false, reason: "address" };
  let zone: string | null = null;
  if (h.facts.zones.length > 0) {
    if (!h.facts.zones.some((z) => z.id === req.zoneId)) return { ok: false, reason: "zone" };
    zone = req.zoneId!;
  }
  return { ok: true, value: { ...value, zone, address } };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function validIsoDate(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Товары корзины для заказа v4. Вариант — отдельный товар v4 с тем же id, что в v3
 * (перенос, copy-from-public): берём его, иначе v4 отказал бы «выберите вариант».
 */
export function cartProductIds(items: HandoffItem[]): string[] {
  const ids: string[] = [];
  for (const it of items) {
    if (!it.product_id) continue;
    const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
    for (let i = 0; i < qty; i++) ids.push(it.product_variant_id || it.product_id);
  }
  return ids;
}

/**
 * Заказ с сайта в v4. Подарочного сертификата, «это подарок» и упаковки в v4
 * нет — честный отказ, а не заказ без них. Промокод — v4.apply_promo после
 * заказа; не принят — заказ отменяется, покупатель видит причину и пробует
 * снова (новое нажатие — новый ключ).
 */
export async function placeOnV4(
  db: V4Db,
  botId: string,
  userKey: string,
  items: HandoffItem[],
  countryCode: string,
  opts: Pick<
    NonNullable<Parameters<typeof placeWebOrder>[4]>,
    "claimId" | "promoCode" | "giftCode" | "gift" | "giftWrap" | "fulfillment" | "contact"
  > & {
    /** Почта из оформления: письмо через 3 часа без оплаты (155) и карточка покупателя. */
    email?: string | null;
  },
  /** Есть вещи в корзине — выдача магазина; null — только цифровое. */
  handover: V4WebHandover | null = null,
): Promise<WebPlaceResult> {
  if (items.some((it) => Number(it.quantity) > WEB_MAX_QTY))
    return { ok: false, reason: "too_many" };
  // «Это подарок» и упаковки в v4 нет; код сертификата гасится на заказ (19.5).
  if (opts.gift || opts.giftWrap) return { ok: false, reason: "gift_unavailable" };
  const ids = cartProductIds(items);
  if (ids.length === 0 || !opts.claimId) return { ok: false, reason: "nothing_imported" };
  // Способ, дата и адрес — до заказа: неверная форма не оставляет открытых заказов.
  const ff = handover ? checkV4Handover(opts.fulfillment, handover) : null;
  if (ff && !ff.ok) return ff;
  const { buyFromChannel } = await import("@/v4/channels/buyer");
  // Вошёл на сайт через Telegram (tg_<id>) — заказ ложится на его покупателя из
  // бота v4: тот же человек видит его в «Мои заказы» и в чате, а не второй карточкой.
  const tg = /^tg_(\d{1,20})$/u.exec(userKey);
  const bought = await buyFromChannel(db, {
    botId,
    channel: tg ? "telegram" : "web",
    externalId: tg ? tg[1]! : userKey,
    country: countryCode,
    productIds: ids,
    claimId: `web:${userKey}:${opts.claimId}`,
    by: "web",
  });
  // Остатка нет и предзаказа нет (106) — «нет в наличии», как у v3.
  if (!bought.ok)
    return { ok: false, reason: bought.code === "sold_out" ? "out_of_stock" : "order_failed" };
  const cancel = async (reason: string) => {
    const { closeOrder } = await import("@/v4/core/money/money");
    await closeOrder(db, {
      botId,
      orderId: bought.orderId,
      status: "cancelled",
      reason,
      by: "web",
    });
  };
  if (ff?.ok && handover) {
    // Куда и когда (103) и плата за зону (119, 141) — как у заказа из чата.
    const { zoneMoney } = await import("@/v4/channels/shop-hook");
    const money = zoneMoney(handover.facts, ff.value.zone);
    const set = await db
      .call("set_fulfillment", {
        p_bot_id: botId,
        p_order_id: bought.orderId,
        p_on: ff.value.on,
        p_zone: ff.value.zone,
        p_address: ff.value.address,
        p_flower:
          ff.value.slot || ff.value.note
            ? { urgency: null, slot: ff.value.slot, note: ff.value.note }
            : null,
        p_phone: opts.contact?.phone ?? null,
        p_zone_fee_minor: money.feeMinor,
        p_zone_fee_currency: money.currency,
        p_free_from_minor: money.freeFromMinor,
        p_free_currency: money.freeCurrency,
      })
      .then(
        (rows) => (rows[0]?.set_fulfillment === false ? "missing" : "ok"),
        (e: unknown) => {
          if (String((e as Error)?.message).includes("v4:date_early")) return "early";
          console.error(`[web-order-v4:${botId}] выдача не записана`, (e as Error)?.message);
          return "failed";
        },
      );
    if (set !== "ok") {
      await cancel(`fulfillment:${set}`);
      // Срок изготовления товара длиннее выбранной даты: ближайшую покажет форма.
      return set === "early" ? { ok: false, reason: "date" } : { ok: false, reason: "missing" };
    }
  }
  const code = opts.promoCode?.trim();
  if (code) {
    const { applyPromo } = await import("@/v4/core/promo");
    const applied = await applyPromo(db, { botId, orderId: bought.orderId, code, by: "web" });
    if (!applied.ok) {
      await cancel(`promo:${applied.reason}`);
      return { ok: false, reason: applied.reason === "used" ? "promo_used" : "promo_invalid" };
    }
  }
  const giftCode = opts.giftCode?.trim();
  if (giftCode) {
    const { applyGift } = await import("@/v4/seller/gifts");
    const off = await applyGift(db, {
      botId,
      code: giftCode,
      orderId: bought.orderId,
      buyerId: bought.buyerId,
      by: "web",
    });
    if (!(off > 0)) {
      await cancel("gift:invalid");
      return { ok: false, reason: "gift_invalid" };
    }
  }
  // Имя и почта из формы — покупателю v4 (155): продавец видит, кто заказал, а
  // напоминание об оплате знает, куда писать. Сбой записи заказ не отменяет.
  if (opts.contact?.name?.trim() || opts.email?.trim()) {
    await db
      .call("set_web_contact", {
        p_bot_id: botId,
        p_buyer_id: bought.buyerId,
        p_name: opts.contact?.name ?? null,
        p_email: opts.email ?? null,
      })
      .catch((e: unknown) =>
        console.error(`[web-order-v4:${botId}] контакт не записан`, (e as Error)?.message),
      );
  }
  return { ok: true, via: "v4", orderId: bought.orderId, no: bought.no };
}

type CartRow = { product_id: string; product_variant_id: string | null; quantity: number };

async function takeBotCart(ctx: TenantContext, customer: Customer): Promise<CartRow[]> {
  const { data, error } = await ctx.db
    .from("cart_items")
    .select("product_id, product_variant_id, quantity")
    .eq("telegram_id", customer.telegramId)
    .order("created_at")
    .order("id");
  if (error) throw serverFailure(`cart: ${error.message}`);
  return data ?? [];
}

async function restoreBotCart(
  ctx: TenantContext,
  customer: Customer,
  rows: CartRow[],
): Promise<void> {
  await clearCart(ctx, customer);
  if (rows.length === 0) return;
  const { error } = await ctx.db.from("cart_items").insert(
    rows.map((r) => ({
      bot_id: ctx.tenant.id,
      telegram_id: customer.telegramId,
      user_key: customer.userKey,
      product_id: r.product_id,
      product_variant_id: r.product_variant_id,
      quantity: r.quantity,
    })),
  );
  if (error) console.error(`[web-order:${ctx.tenant.id}] корзина бота не вернулась`, error.message);
}

async function placeFromCart(
  ctx: TenantContext,
  customer: Customer,
  items: HandoffItem[],
  countryCode: string,
  opts: Parameters<typeof placeWebOrder>[4] = {},
): Promise<WebPlaceResult> {
  await clearCart(ctx, customer);
  if ((await importItems(ctx, customer, items)) === 0)
    return { ok: false, reason: "nothing_imported" };
  const cart = await listCart(ctx, customer);
  const discounts = {
    ...(opts.promoCode?.trim() ? { promoCode: opts.promoCode.trim() } : {}),
    ...(opts.giftCode?.trim() ? { giftCode: opts.giftCode.trim() } : {}),
    ...(opts.gift ? { gift: opts.gift, giftWrap: Boolean(opts.giftWrap) } : {}),
  };
  let r: PlaceOrderResult;
  if (!cart.some((it) => it.products?.fulfillment_kind === "physical")) {
    r = await placeOrder(ctx, customer, countryCode, discounts);
  } else {
    const f = await resolveWebFulfillment(ctx, customer, opts.fulfillment, countryCode);
    if (!f.ok) {
      await clearCart(ctx, customer);
      return f;
    }
    r = await placeOrder(ctx, customer, countryCode, { ...discounts, fulfillment: f.input });
  }
  if (!r.ok || !opts.contact) return r;
  const patch = {
    display_name: opts.contact.name.slice(0, 64),
    contact: opts.contact.phone,
  };
  const named = await ctx.db.from("orders").update(patch).eq("id", r.order.id);
  // Заказ уже оформлен: сбой имени и телефона не отменяет его, но виден в журнале.
  if (named.error) console.error("[web-order] контакт не записан", named.error.message);
  return { ...r, order: { ...r.order, ...patch } };
}

/** «Отправка» материалов покупателю с сайта: они уже на странице заказа. */
export const webMaterialSender: MaterialSender = async () => "sent";

export function deliverWebOrder(
  ctx: TenantContext,
  orderId: number,
  actor?: string,
): Promise<DeliverResult> {
  // Спросить язык негде — при нескольких языках отдаём все.
  return deliverOrder(ctx, orderId, webMaterialSender, {
    lang: ctx.tenant.settings.default_locale ?? "ru",
    allWhenAmbiguous: true,
    ...(actor ? { actor } : {}),
  });
}
