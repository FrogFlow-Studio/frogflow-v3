/**
 * Путь покупателя без модели: каталог, карточка, оформление нажатиями,
 * заказ один раз, карточка статуса из книги. Свободный текст заказом не
 * становится. Голос и реакция заказ не создают.
 */

import { imagePath } from "@/core/catalog/image-url";
import { sha256Hex } from "@/lib/hash";
import { openCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { orderMoney, submitReceiptFile } from "../core/money/money";
import { listProducts, touchBuyer } from "../core/platform";
import { createOffer, pressBuy } from "../seller/offers";
import {
  catalogCard,
  deliverPlan,
  orderCard,
  productCard,
  voiceCard,
  type CardChannel,
  type Delivery,
  type ShopCard,
} from "./card";
import { startFunnel, type FunnelStart } from "./funnel-start";
import {
  checkoutView,
  emptyDraft,
  pressCheckout,
  typeCheckout,
  type CheckoutDraft,
  type CheckoutShop,
} from "./checkout-card";

export type ShopMemory = {
  messageId: string | null;
  page: number;
  draft: CheckoutDraft;
  offerId: string | null;
  orderId: string | null;
  buyerId: string | null;
  handoff: boolean;
};

export type ShopTap =
  | { kind: "start" }
  | { kind: "button"; data: string }
  | { kind: "text"; text: string }
  | { kind: "voice" }
  | { kind: "reaction" }
  | { kind: "photo"; bytes: Uint8Array }
  | { kind: "story"; productId: string }
  | { kind: "refresh" };

export type ShopTurnResult = {
  memory: ShopMemory;
  delivery: Delivery | null;
  silent: boolean;
};

export function emptyMemory(): ShopMemory {
  return {
    messageId: null,
    page: 0,
    draft: emptyDraft(),
    offerId: null,
    orderId: null,
    buyerId: null,
    handoff: false,
  };
}

function draftStarted(draft: CheckoutDraft): boolean {
  return Boolean(
    draft.lang ||
    draft.country ||
    draft.payMethod ||
    draft.fulfillment ||
    draft.date ||
    draft.zone ||
    draft.address,
  );
}

function inboundOpen(input: { windowOpen?: boolean }): boolean {
  return input.windowOpen !== false;
}

async function spokenLang(
  db: V4Db,
  input: { botId: string; channel: CardChannel; chatId: string; memory: ShopMemory },
): Promise<string> {
  if (input.memory.draft.lang) return input.memory.draft.lang;
  const row = await db.call("buyer_language", {
    p_bot_id: input.botId,
    p_channel: input.channel,
    p_external_id: input.chatId,
  });
  const lang = row[0]?.buyer_language;
  return typeof lang === "string" && lang !== "" ? lang : "ru";
}

function fromLaunch(memory: ShopMemory, run: FunnelStart): ShopTurnResult | null {
  if (!run.taken) return null;
  if (run.delivery) {
    if (run.offerId) memory.offerId = run.offerId;
    return { memory, delivery: run.delivery, silent: false };
  }
  if (run.repeat) return quiet(memory);
  return null;
}

function quiet(memory: ShopMemory): ShopTurnResult {
  return { memory, delivery: null, silent: true };
}

function show(channel: CardChannel, memory: ShopMemory, card: ShopCard): ShopTurnResult {
  return {
    memory,
    delivery: deliverPlan(channel, card, memory.messageId),
    silent: false,
  };
}

async function buyerOf(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    memory: ShopMemory;
    country?: string | null;
    language?: string | null;
  },
): Promise<string> {
  const buyerId = await touchBuyer(db, {
    botId: input.botId,
    channel: input.channel,
    externalId: input.chatId,
    country: input.country ?? null,
    language: input.language ?? null,
  });
  input.memory.buyerId = buyerId;
  return buyerId;
}

async function catalog(
  db: V4Db,
  botId: string,
  channel: CardChannel,
  memory: ShopMemory,
): Promise<ShopTurnResult> {
  const products = (await listProducts(db, botId)).filter((p) => p.status === "active");
  const page = Math.min(memory.page, Math.max(products.length - 1, 0));
  memory.page = page;
  return show(
    channel,
    memory,
    catalogCard({
      items: products.map((p) => ({ id: p.id, title: p.title })),
      page,
      lang: memory.draft.lang ?? "ru",
    }),
  );
}

async function photoUrl(
  db: V4Db,
  botId: string,
  productId: string,
  appUrl?: string,
): Promise<string | undefined> {
  if (!appUrl) return undefined;
  const row = await db.call("product_photo", { p_bot_id: botId, p_product_id: productId });
  const path = row[0]?.product_photo;
  if (typeof path !== "string" || path === "") return undefined;
  return `${appUrl.replace(/\/$/, "")}${imagePath(botId, path)}`;
}

async function openProduct(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    shopBase?: string;
    appUrl?: string;
    memory: ShopMemory;
    productId: string;
  },
): Promise<ShopTurnResult> {
  const buyerId = await buyerOf(db, input);
  const made = await createOffer(db, {
    botId: input.botId,
    buyerId,
    productIds: [input.productId],
    mode: "live",
  });
  if (!made.ok) return catalog(db, input.botId, input.channel, input.memory);
  const lang = input.memory.draft.lang ?? "ru";
  input.memory.offerId = made.offer.offerId;
  input.memory.orderId = null;
  input.memory.draft = { ...emptyDraft(), lang: input.memory.draft.lang };
  const item = made.offer.items[0];
  const photo = await photoUrl(db, input.botId, input.productId, input.appUrl);
  return show(
    input.channel,
    input.memory,
    productCard({
      title: item?.title ?? "",
      totalMinor: made.offer.totalMinor,
      currency: made.offer.currency,
      offerId: made.offer.offerId,
      lang,
      productId: input.productId,
      ...(photo ? { photoUrl: photo } : {}),
      ...(input.shopBase ? { shopBase: input.shopBase } : {}),
    }),
  );
}

async function orderFace(
  db: V4Db,
  botId: string,
  channel: CardChannel,
  memory: ShopMemory,
): Promise<ShopTurnResult> {
  if (!memory.orderId) return catalog(db, botId, channel, memory);
  const money = await orderMoney(db, botId, memory.orderId);
  if (!money) return catalog(db, botId, channel, memory);
  const lines = await db.call("money_lines", { p_bot_id: botId, p_order_id: memory.orderId });
  const stepRow = await db.call("order_step", { p_bot_id: botId, p_order_id: memory.orderId });
  const step = stepRow[0] ? (stepRow[0].order_step as string | null) : null;
  const can = await db.call("buyer_can_cancel", { p_bot_id: botId, p_order_id: memory.orderId });
  const status = await db.call("order_status", { p_bot_id: botId, p_order_id: memory.orderId });
  const others = lines
    .filter((r) => r.order_currency !== true)
    .map((r) => ({ currency: String(r.currency), amountMinor: Number(r.amount_minor) }));
  return show(
    channel,
    memory,
    orderCard({
      no: money.no,
      state: money.state,
      paidMinor: money.paidMinor,
      dueMinor: money.dueMinor,
      totalMinor: money.totalMinor,
      currency: money.currency,
      ...(others.length ? { others } : {}),
      ...(step ? { step } : {}),
      lang: memory.draft.lang ?? "ru",
      cancellable: can[0]?.buyer_can_cancel === true,
      cancelled: status[0]?.order_status === "cancelled",
    }),
  );
}

async function place(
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
  const pressed = await pressBuy(db, { botId: input.botId, buyerId, offerId });
  if (pressed.kind === "new_offer") {
    input.memory.offerId = pressed.offer.offerId;
    input.memory.orderId = null;
    const item = pressed.offer.items[0];
    const lang = input.memory.draft.lang ?? "ru";
    const photo = item ? await photoUrl(db, input.botId, item.productId, input.appUrl) : undefined;
    return show(
      input.channel,
      input.memory,
      productCard({
        title: item?.title ?? "",
        totalMinor: pressed.offer.totalMinor,
        currency: pressed.offer.currency,
        offerId: pressed.offer.offerId,
        lang,
        ...(item ? { productId: item.productId } : {}),
        ...(photo ? { photoUrl: photo } : {}),
        ...(input.shopBase ? { shopBase: input.shopBase } : {}),
      }),
    );
  }
  if (pressed.kind === "refused") return catalog(db, input.botId, input.channel, input.memory);
  input.memory.orderId = pressed.orderId;
  const draft = input.memory.draft;
  if (input.shop.physical && draft.date) {
    await db.call("set_fulfillment", {
      p_bot_id: input.botId,
      p_order_id: pressed.orderId,
      p_on: draft.date,
      p_zone: draft.zone,
      p_address: draft.address,
      p_flower: input.shop.flowers
        ? { urgency: draft.urgency, slot: draft.slot, note: draft.address }
        : null,
    });
  }
  return orderFace(db, input.botId, input.channel, input.memory);
}

async function rememberHuman(db: V4Db, botId: string, memory: ShopMemory): Promise<void> {
  memory.handoff = true;
  if (!memory.buyerId) return;
  await openCase(db, {
    botId,
    kind: "handoff",
    dedupeKey: `shop:${memory.buyerId}`,
    by: "buyer",
    buyerId: memory.buyerId,
    ...(memory.orderId ? { orderId: memory.orderId } : {}),
  });
}

export async function shopTurn(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    shop: CheckoutShop;
    memory: ShopMemory;
    tap: ShopTap;
    shopBase?: string;
    appUrl?: string;
    windowOpen?: boolean;
    /** Номер события. Повтор того же номера карточку воронки второй раз не шлёт. */
    eventId?: string;
  },
): Promise<ShopTurnResult> {
  const memory = input.memory;
  if (input.tap.kind === "reaction") return quiet(memory);
  if (input.tap.kind === "voice") {
    return {
      memory,
      delivery: deliverPlan(input.channel, voiceCard(memory.draft.lang ?? "ru"), null),
      silent: false,
    };
  }
  if (input.tap.kind === "refresh") return orderFace(db, input.botId, input.channel, memory);
  if (input.tap.kind === "start") {
    memory.handoff = false;
    await buyerOf(db, input);
    const lang = await spokenLang(db, input);
    const run = await startFunnel(db, {
      botId: input.botId,
      channel: input.channel,
      chatId: input.chatId,
      triggerKind: "start",
      windowOpen: inboundOpen(input),
      lang,
      messageId: memory.messageId,
      eventId: input.eventId ?? input.chatId,
    });
    if (run.delivery) {
      const shown = fromLaunch(memory, run);
      if (shown) return shown;
    }
    return catalog(db, input.botId, input.channel, memory);
  }
  if (input.tap.kind === "story") {
    const lang = await spokenLang(db, input);
    const run = await startFunnel(db, {
      botId: input.botId,
      channel: input.channel,
      chatId: input.chatId,
      triggerKind: "story",
      triggerValue: input.tap.productId,
      windowOpen: inboundOpen(input),
      lang,
      messageId: memory.messageId,
      eventId: input.eventId ?? input.chatId,
    });
    return fromLaunch(memory, run) ?? quiet(memory);
  }
  if (input.tap.kind === "photo") {
    if (!memory.orderId || input.tap.bytes.byteLength === 0) return quiet(memory);
    const fingerprint = sha256Hex(input.tap.bytes);
    const seen = await db.call("receipt_seen", {
      p_bot_id: input.botId,
      p_fingerprint: fingerprint,
    });
    if (seen[0]?.receipt_seen === true) return orderFace(db, input.botId, input.channel, memory);
    const saved = await submitReceiptFile(db, {
      botId: input.botId,
      orderId: memory.orderId,
      storagePath: `${input.botId}/receipt-${fingerprint}`,
      fingerprint,
      bytes: input.tap.bytes,
      by: input.channel,
    });
    if (!saved.ok) return orderFace(db, input.botId, input.channel, memory);
    return orderFace(db, input.botId, input.channel, memory);
  }
  if (input.tap.kind === "text") {
    if (memory.handoff) return quiet(memory);
    const view = checkoutView(memory.draft, input.shop);
    if (view.needText) {
      const next = typeCheckout(memory.draft, input.tap.text, input.shop);
      memory.draft = next.draft;
      if (next.done && memory.offerId) return place(db, input);
      return show(input.channel, memory, next.card);
    }
    const lang = await spokenLang(db, input);
    const run = await startFunnel(db, {
      botId: input.botId,
      channel: input.channel,
      chatId: input.chatId,
      triggerKind: "keyword",
      triggerValue: input.tap.text,
      windowOpen: inboundOpen(input),
      lang,
      messageId: memory.messageId,
      eventId: input.eventId ?? input.chatId,
    });
    return fromLaunch(memory, run) ?? quiet(memory);
  }
  const data = input.tap.data;
  if (data !== "human") memory.handoff = false;
  if (data.startsWith("nav:")) {
    memory.page = Number(data.slice(4)) || 0;
    return catalog(db, input.botId, input.channel, memory);
  }
  if (data.startsWith("open:")) {
    return openProduct(db, {
      ...input,
      productId: data.slice(5),
      ...(input.appUrl ? { appUrl: input.appUrl } : {}),
    });
  }
  if (data === "cart" || (data === "back" && memory.orderId)) {
    return catalog(db, input.botId, input.channel, memory);
  }
  if (data === "back" && !draftStarted(memory.draft)) {
    memory.offerId = memory.orderId ? memory.offerId : null;
    return catalog(db, input.botId, input.channel, memory);
  }
  if (data === "cancel" && memory.orderId) {
    // Отмена только своего открытого заказа без денег и без чека на проверке: решает
    // база под замком строки заказа (v4.cancel_by_buyer). Иначе карточка показывает заказ как есть.
    const money = await orderMoney(db, input.botId, memory.orderId);
    if (money) {
      const buyerId = await buyerOf(db, input);
      await db.call("cancel_by_buyer", {
        p_bot_id: input.botId,
        p_buyer_id: buyerId,
        p_order_no: money.no,
      });
    }
    return orderFace(db, input.botId, input.channel, memory);
  }
  if (data === "human") {
    await buyerOf(db, input);
    await rememberHuman(db, input.botId, memory);
    if (memory.orderId) return orderFace(db, input.botId, input.channel, memory);
    return show(input.channel, memory, checkoutView(memory.draft, input.shop).card);
  }
  if (data.startsWith("offer:")) {
    memory.offerId = data.slice(6).toUpperCase();
    const ready = checkoutView(memory.draft, input.shop);
    if (!ready.done) return show(input.channel, memory, ready.card);
    return place(db, input);
  }
  if (data.startsWith("f:")) {
    const lang = await spokenLang(db, input);
    const run = await startFunnel(db, {
      botId: input.botId,
      channel: input.channel,
      chatId: input.chatId,
      triggerKind: "button",
      triggerValue: data,
      windowOpen: inboundOpen(input),
      lang,
      messageId: memory.messageId,
      eventId: input.eventId ?? input.chatId,
    });
    const hit = fromLaunch(memory, run);
    if (hit) return hit;
  }
  const view = pressCheckout(memory.draft, data, input.shop);
  memory.draft = view.draft;
  if (view.done && memory.offerId) return place(db, input);
  return show(input.channel, memory, view.card);
}
