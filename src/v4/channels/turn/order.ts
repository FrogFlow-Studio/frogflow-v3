/**
 * Оформление и заказ: карточка заказа, оплата, ссылка на оплату, промокод.
 */

import type { V4Db } from "../../core/db";
import { orderMoney, orderPayNow } from "../../core/money/money";
import { applyPromo, normalizePromoCode, orderPromo, type PromoRefusal } from "../../core/promo";
import { orderPoints } from "../../core/points";
import { orderAllLangs } from "../../core/all-langs";
import { applyGift } from "../../seller/gifts";
import { trackingOf } from "../../core/tracking";
import { proofEta } from "../../core/proof-eta";
import { pressBuy } from "../../seller/offers";
import { clearCartAfterOrder, markCartOffered, readCart } from "../../core/cart/cart";
import { orderCard, productCard, type CardChannel, type OrderPay } from "../card";
import { OFFER_RENEWED, offerGoneKey } from "../words";
import { type CheckoutShop } from "../checkout-card";
import {
  ShopModules,
  moduleOn,
  ShopMemory,
  PayLinker,
  ShopTurnResult,
  PAY_LINK_HOLD_MS,
} from "./memory";
import { show, buyerOf, langKey } from "./common";
import { catalog, relatedOf, localNames, photoUrl } from "./catalog";

async function orderPay(
  db: V4Db,
  botId: string,
  orderId: string,
  memory: ShopMemory,
  link?: string | null,
): Promise<OrderPay> {
  const row = (await db.call("order_pay", { p_bot_id: botId, p_order_id: orderId }))[0]
    ?.order_pay as
    | { kind?: string | null; details?: string | null; receipt?: OrderPay["receipt"] }
    | null
    | undefined;
  // «Чек получен — кто проверит» (171): только пока чек ждёт проверки.
  const eta =
    row?.receipt?.status === "waiting" ? await proofEta(db, botId) : { on: false, checker: null };
  return {
    kind: row?.kind ?? null,
    details: row?.details ?? null,
    receipt: row?.receipt ?? null,
    askReceipt: memory.askReceipt === true,
    ...(eta.on ? { eta: { checker: eta.checker } } : {}),
    ...(link !== undefined ? { link } : {}),
  };
}

export async function orderFace(
  db: V4Db,
  botId: string,
  channel: CardChannel,
  memory: ShopMemory,
  mods: ShopModules,
  link?: string | null,
  refused?: PromoRefusal,
): Promise<ShopTurnResult> {
  if (!memory.orderId) return catalog(db, botId, channel, memory);
  const money = await orderMoney(db, botId, memory.orderId);
  if (!money) return catalog(db, botId, channel, memory);
  const lines = await db.call("money_lines", { p_bot_id: botId, p_order_id: memory.orderId });
  const stepRow = await db.call("order_step", { p_bot_id: botId, p_order_id: memory.orderId });
  const step = stepRow[0] ? (stepRow[0].order_step as string | null) : null;
  const can = await db.call("buyer_can_cancel", { p_bot_id: botId, p_order_id: memory.orderId });
  const status = await db.call("order_status", { p_bot_id: botId, p_order_id: memory.orderId });
  const pay = await orderPay(db, botId, memory.orderId, memory, link);
  const payNow = money.dueMinor > 0 ? await orderPayNow(db, botId, memory.orderId) : null;
  // «Где мой заказ» и ввод промокода — модули тарифа (order_status, coupons):
  // без модуля строки трека и кнопки «Промокод» нет, уже применённый код виден.
  const track = moduleOn(mods, "order_status")
    ? await db.call("order_tracking", { p_bot_id: botId, p_order_id: memory.orderId })
    : [];
  const tracking = trackingOf(track[0]?.order_tracking);
  const found = await orderPromo(db, botId, memory.orderId);
  const promo = moduleOn(mods, "coupons") ? found : { ...found, can: false };
  if (!promo.can) memory.askPromo = false;
  // Баллы (121) — модуль loyalty: без модуля ни баланса, ни кнопки «Списать».
  const points = moduleOn(mods, "loyalty") ? await orderPoints(db, botId, memory.orderId) : null;
  // «Все языки» (165): кнопки нет, пока магазин не предлагает и у товара один язык.
  const allLangs = await orderAllLangs(db, botId, memory.orderId);
  const others = lines
    .filter((r) => r.order_currency !== true)
    .map((r) => ({ currency: String(r.currency), amountMinor: Number(r.amount_minor) }));
  return show(
    channel,
    memory,
    orderCard({
      no: money.no,
      orderId: memory.orderId,
      state: money.state,
      paidMinor: money.paidMinor,
      dueMinor: money.dueMinor,
      ...(payNow != null && payNow < money.dueMinor ? { payNowMinor: payNow } : {}),
      totalMinor: money.totalMinor,
      currency: money.currency,
      ...(others.length ? { others } : {}),
      ...(step ? { step } : {}),
      ...(tracking ? { tracking } : {}),
      lang: memory.draft.lang ?? "ru",
      cancellable: can[0]?.buyer_can_cancel === true,
      cancelled: status[0]?.order_status === "cancelled",
      pay,
      promo: {
        ...promo,
        ...(memory.askPromo ? { ask: true } : {}),
        ...(refused ? { refused } : {}),
      },
      ...(points ? { points } : {}),
      ...(allLangs && (allLangs.can || allLangs.on)
        ? {
            allLangs: {
              on: allLangs.on,
              langs: allLangs.langs,
              extraMinor: allLangs.extraMinor,
              can: allLangs.can,
            },
          }
        : {}),
    }),
  );
}

export async function place(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    shop: CheckoutShop;
    memory: ShopMemory;
    shopBase?: string;
    appUrl?: string;
  },
): Promise<ShopTurnResult> {
  const offerId = input.memory.offerId;
  if (!offerId) return catalog(db, input.botId, input.channel, input.memory);
  const buyerId = await buyerOf(db, {
    ...input,
    country: input.memory.draft.country,
    language: input.memory.draft.lang,
  });
  // Язык и страна из оформления — в карточку покупателя до заказа: заказ берёт
  // страну (а с ней валюту и реквизиты) оттуда, уведомления — язык.
  await db.call("remember_buyer", {
    p_bot_id: input.botId,
    p_buyer_id: buyerId,
    p_language: input.memory.draft.lang ?? "",
    p_country: input.memory.draft.country ?? "",
  });
  const pressed = await pressBuy(db, { botId: input.botId, buyerId, offerId });
  if (pressed.kind === "new_offer") {
    // Предложение из «Корзины» обновилось (цена, срок): корзина ждёт новое.
    const cart = await readCart(db, input.botId, buyerId);
    if (cart.offerId === offerId.toUpperCase())
      await markCartOffered(db, input.botId, buyerId, cart.rev, pressed.offer.offerId);
    input.memory.offerId = pressed.offer.offerId;
    input.memory.orderId = null;
    const item = pressed.offer.items[0];
    const lang = input.memory.draft.lang ?? "ru";
    const photo = item ? await photoUrl(db, input.botId, item.productId, input.appUrl) : undefined;
    const related = item
      ? await relatedOf(db, input.botId, item.productId, lang, input.shop.modules)
      : [];
    const local = item
      ? await localNames(db, input.botId, [item.productId], lang)
      : new Map<string, string>();
    const fresh = productCard({
      title: (item && local.get(item.productId)) ?? item?.title ?? "",
      totalMinor: pressed.offer.totalMinor,
      currency: pressed.offer.currency,
      offerId: pressed.offer.offerId,
      lang,
      related,
      ...(item ? { productId: item.productId } : {}),
      ...(photo ? { photoUrl: photo } : {}),
      ...(input.shopBase ? { shopBase: input.shopBase } : {}),
    });
    // Покупатель нажал «Купить», а заказ не создан: строка, почему карточка новая (10.3).
    const why = OFFER_RENEWED[pressed.was][langKey(input.memory)];
    return show(input.channel, input.memory, { ...fresh, text: `${why}\n\n${fresh.text}` });
  }
  if (pressed.kind === "refused")
    return catalog(
      db,
      input.botId,
      input.channel,
      input.memory,
      undefined,
      offerGoneKey(pressed.reason),
    );
  input.memory.orderId = pressed.orderId;
  // Заказ из «Корзины» (115): корзина Mini App пустеет, другое предложение её не трогает.
  if (!pressed.reused) await clearCartAfterOrder(db, input.botId, buyerId, { offerId });
  input.memory.askReceipt = false;
  input.memory.askPromo = false;
  const draft = input.memory.draft;
  if (draft.payMethod)
    await db.call("set_pay_kind", {
      p_bot_id: input.botId,
      p_order_id: pressed.orderId,
      p_kind: draft.payMethod,
    });
  if (input.shop.physical && draft.date) {
    // Плата за зону (119): цена в валюте продавца, в валюту заказа её переводит база.
    const zone = draft.zone ? input.shop.zones.find((z) => z.id === draft.zone) : undefined;
    await db.call("set_fulfillment", {
      p_bot_id: input.botId,
      p_order_id: pressed.orderId,
      p_on: draft.date,
      p_zone: draft.zone,
      p_address: draft.address,
      p_flower: input.shop.flowers
        ? { urgency: draft.urgency, slot: draft.slot, note: draft.note || null }
        : null,
      p_phone: draft.phone,
      p_zone_fee_minor: zone?.feeMinor ?? 0,
      p_zone_fee_currency: zone?.currency ?? null,
      // Бесплатная доставка от суммы (141): порог решает база по сумме заказа.
      p_free_from_minor: zone?.freeFromMinor ?? null,
      p_free_currency: zone?.freeCurrency ?? null,
    });
  }
  return orderFace(db, input.botId, input.channel, input.memory, input.shop.modules);
}

/**
 * Ссылка шлюза по нажатию «Оплатить». Заказ закрыт, долга нет или способ —
 * перевод: ссылки нет. Выданная ссылка — строка pay_links на сутки
 * (пока она живёт, покупатель сам заказ не отменит: деньги могут прийти).
 */
export async function payLinkFor(
  db: V4Db,
  botId: string,
  orderId: string,
  linker: PayLinker | undefined,
  /** Шлюз, выбранный на странице оплаты (116): только у заказа со способом «online». */
  gateway?: string,
): Promise<string | null> {
  const money = await orderMoney(db, botId, orderId);
  const pay = (await db.call("order_pay", { p_bot_id: botId, p_order_id: orderId }))[0]
    ?.order_pay as { kind?: string | null } | null | undefined;
  const own = pay?.kind;
  if (gateway !== undefined && (own !== "online" || gateway === "online")) return null;
  const kind = gateway ?? own;
  if (!money || !linker || !kind || kind === "transfer" || !(money.dueMinor > 0)) return null;
  // Ссылка — на сумму «сейчас» (135): задаток, пока он не внесён; «при получении» — без ссылки.
  const now = await orderPayNow(db, botId, orderId);
  if (!(now != null && now > 0)) return null;
  const status = await db.call("order_status", { p_bot_id: botId, p_order_id: orderId });
  if (status[0]?.order_status !== "open") return null;
  const order = { orderId, no: money.no, kind, dueMinor: now, currency: money.currency };
  // Страница оплаты (116) денег не принимает: отмену держит только ссылка шлюза,
  // которую покупатель возьмёт уже на странице.
  if (kind === "online") {
    try {
      return await linker(order);
    } catch {
      return null;
    }
  }
  // Пока шлюз отвечает, отмену держит короткий замок (2 минуты): обрыв между
  // выдачей и снятием не запирает заказ на сутки (054, разбор 12.2). Сутки —
  // только когда ссылка уже есть и покупатель её получит.
  const holdId = (
    await db.call("issue_pay_link", {
      p_bot_id: botId,
      p_order_id: orderId,
      p_expires_at: new Date(Date.now() + PAY_LINK_HOLD_MS).toISOString(),
    })
  )[0]?.issue_pay_link;
  let url: string | null = null;
  try {
    url = await linker(order);
  } catch {
    url = null;
  }
  if (!url) {
    if (typeof holdId === "string")
      await db.call("drop_pay_link", { p_bot_id: botId, p_link_id: holdId });
    return null;
  }
  const dayId = (
    await db.call("issue_pay_link", {
      p_bot_id: botId,
      p_order_id: orderId,
      p_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    })
  )[0]?.issue_pay_link;
  if (typeof holdId === "string")
    await db.call("drop_pay_link", { p_bot_id: botId, p_link_id: holdId });
  return typeof dayId === "string" ? url : null;
}

/**
 * Текст при открытом заказе — может быть промокодом (047). После «Промокод» любой
 * код-образный текст применяется, отказ показывается. Без нажатия (Direct, где
 * кнопки «Промокод» может не быть) — применяется только существующий код, иначе
 * текст идёт обычным путём (поиск, вопрос продавцу).
 */
export async function typedPromo(
  db: V4Db,
  botId: string,
  memory: ShopMemory,
  text: string,
  channel: CardChannel,
  mods: ShopModules,
): Promise<ShopTurnResult | null> {
  const asked = memory.askPromo === true;
  memory.askPromo = false;
  // Без модулей coupons и gift_certificates код не применяется: текст идёт обычным путём.
  const coupons = moduleOn(mods, "coupons");
  const gifts = moduleOn(mods, "gift_certificates");
  if (!coupons && !gifts) return null;
  // Код — одно «слово» без пробелов. Промокод — по своим правилам букв, сертификат —
  // любой код, который выдал продавец.
  const word = text.trim();
  if (!memory.orderId || !word || /\s/.test(word) || word.length > 64) return null;
  let refused: PromoRefusal = "not_found";
  if (
    coupons &&
    normalizePromoCode(word) &&
    (asked || (await orderPromo(db, botId, memory.orderId)).can)
  ) {
    const r = await applyPromo(db, { botId, orderId: memory.orderId, code: text, by: channel });
    if (r.ok) return orderFace(db, botId, channel, memory, mods);
    refused = r.reason;
  }
  // Не промокод — может быть, код подарочного сертификата (18.2, 100): гасится
  // на этот заказ, сумма к оплате уменьшается.
  if (gifts && refused === "not_found" && memory.buyerId) {
    const amount = await applyGift(db, {
      botId,
      code: text,
      orderId: memory.orderId,
      buyerId: memory.buyerId,
      by: channel,
    });
    if (amount > 0) return orderFace(db, botId, channel, memory, mods);
  }
  if (!asked && refused === "not_found") return null;
  return orderFace(db, botId, channel, memory, mods, undefined, refused);
}
