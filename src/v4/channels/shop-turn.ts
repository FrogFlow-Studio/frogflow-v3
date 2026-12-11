/**
 * Путь покупателя без модели: каталог, карточка, оформление нажатиями,
 * заказ один раз, карточка статуса из книги. Свободный текст заказом не
 * становится. Голос и реакция заказ не создают.
 */

import { CATALOG, WORD_TEXTS } from "./buyer-texts";
import { listVariants } from "../seller/variants";
import { imagePath } from "@/core/catalog/image-url";
import { sha256Hex } from "@/lib/hash";
import { openCase } from "../core/cases/cases";
import { issueCabinetLink } from "../core/access/access";
import type { V4Db } from "../core/db";
import { orderMoney, submitReceipt } from "../core/money/money";
import { listProducts, productStock, touchBuyer } from "../core/platform";
import { applyPromo, normalizePromoCode, orderPromo, type PromoRefusal } from "../core/promo";
import { applyGift } from "../seller/gifts";
import { trackingOf } from "../core/tracking";
import { enterGiveaway, giveawayFromStart, publicGiveaway } from "../core/giveaways";
import { createOffer, peekOffer, pressBuy } from "../seller/offers";
import { productLinks, type RelatedProduct } from "../seller/product-links";
import { localTitles } from "../seller/product-texts";
import { blockedButton, blockedText, buyerIsBlocked } from "../seller/milestone";
import {
  cartCard,
  catalogCard,
  foundCard,
  giveawayCard,
  offerHeadLine,
  deliverPlan,
  orderCard,
  productCard,
  variantsCard,
  voiceCard,
  type CardButton,
  type CardChannel,
  type CardLang,
  type Delivery,
  type OrderPay,
  type ShopCard,
} from "./card";
import { startFunnel, type FunnelStart } from "./funnel-start";
import type { ModuleKey } from "@/core/modules/registry";
import {
  HUMAN_REPLY,
  LIST_HINT,
  PHOTO_TO_SELLER,
  RECEIPT_REPEAT,
  isCatalogWord,
  isGiftWord,
  isHumanCallWord,
  isInviteWord,
  isPaidReport,
  isPromoWord,
  isPlusReply,
  isReorderWord,
  hashTags,
  languageWord,
  NO_REORDER,
  OFFER_GONE,
  OFFER_RENEWED,
  offerGoneKey,
  OWNED,
  pickNumbers,
  searchWords,
  titleMatches,
} from "./words";
import {
  buyerLessons,
  completeFromChat,
  earlierUndone,
  isLessonsWord,
  lessonAheadNote,
  lessonChatCard,
  lessonCut,
  lessonMarked,
  lessonsCard,
  type BuyerLesson,
} from "./lessons-chat";
import {
  checkoutView,
  emptyDraft,
  pressCheckout,
  typeCheckout,
  type CheckoutDraft,
  type CheckoutShop,
} from "./checkout-card";

/** Модули тарифа магазина (tenant.modules). Нет объекта — всё включено (тесты хода). */
export type ShopModules = Partial<Record<ModuleKey, boolean>> | undefined;

/**
 * «Пригласи друга» (095): имя бота для ссылки ref_<id> и процент скидки продавца
 * (настройка v3 referral_discount_percent). Читается только когда нужен.
 */
export type ShopReferral = { botUsername?: string; percent: () => Promise<number> };
export function moduleOn(mods: ShopModules, key: ModuleKey): boolean {
  return mods === undefined || mods[key] === true;
}

/** Вариантов в одной карточке не больше: Telegram показывает их кнопками в столбик. */
const VARIANTS_MAX = 12;

const NO_FUNNEL: FunnelStart = { taken: false, repeat: false, delivery: null, offerId: null };

/** Автоворонка — модуль funnel: без него пуск не идёт, ход продолжается обычным путём. */
function funnelIf(
  mods: ShopModules,
  ...args: Parameters<typeof startFunnel>
): Promise<FunnelStart> {
  return moduleOn(mods, "funnel") ? startFunnel(...args) : Promise.resolve(NO_FUNNEL);
}

export type ShopMemory = {
  messageId: string | null;
  page: number;
  draft: CheckoutDraft;
  offerId: string | null;
  orderId: string | null;
  buyerId: string | null;
  handoff: boolean;
  /** Покупатель нажал «Я оплатил»: карточка просит фото чека. */
  askReceipt?: boolean;
  /** Покупатель нажал «Промокод»: следующий текст — код (047). */
  askPromo?: boolean;
  /** Когда продавец последний раз ответил руками (мс): свободный текст покупателя бот не трогает. */
  sellerAt?: number;
  /** Direct: когда показали список товаров (мс) — слова после него получат одну подсказку про номер. */
  listedAt?: number;
  /** Подсказку про номер после этого списка уже дали. */
  listHinted?: boolean;
  /**
   * Товары последней выдачи поиска или метки (#тег) по порядку номеров в ней.
   * Пока список свежий, «1» значит первый товар выдачи, а не каталога.
   */
  found?: string[];
  /** Варианты товара, показанные списком (096): «2» в Direct — второй вариант. */
  variants?: string[];
  /** «Купить» по купленному: о каком заказе уже сказали (товар:номер:состояние) — повтор молчит. */
  ownedKey?: string;
  /**
   * Продавец проверяет магазин глазами покупателя из своего чата уведомлений
   * (/buyer, разбор 4.13): его сообщения идут ходом покупателя до /seller.
   */
  asBuyer?: true;
  /** Когда последний раз ответили на голосовое или фото вне оплаты (мс): не чаще раза в 10 минут. */
  nonTextAt?: number;
  /** Заблокированному покупателю ответ «вы заблокированы» показан (мс): на слова и фото — не чаще раза в 10 минут. */
  blockedAt?: number;
  /**
   * Direct показывает три кнопки. Шаг оформления с большим числом вариантов
   * (даты, зоны, языки, способы) перечисляет их номерами в тексте; здесь —
   * данные кнопок по порядку номеров и когда показали (разбор 06.12, 11.1, 11.2).
   */
  choices?: { data: string[]; at: number };
  /** Какое правило Zernio последним написало покупателю и когда (мс): «+» — его вторая ступень. */
  automation?: { id: string; at: number };
};

/**
 * Что из памяти уже принято книгой, а не просто показано (разбор 8.8). Покупатель,
 * предложение, заказ и передача продавцу записаны в базе (buyers, offers, orders,
 * дело handoff) в ходе хода. Если карточка точно не дошла, экран возвращается к
 * прежнему (страница, оформление, выдача, «ждём чек»), а принятое остаётся:
 * повтор нажатия найдёт тот же заказ, а бот не заговорит поверх продавца.
 */
export const ACCEPTED_MEMORY = ["buyerId", "offerId", "orderId", "handoff"] as const;

/** Прежний экран и принятое этим ходом: память после точно не дошедшей карточки. */
export function keepAccepted(before: ShopMemory, after: ShopMemory): ShopMemory {
  const back: ShopMemory = { ...before };
  for (const key of ACCEPTED_MEMORY) (back as Record<string, unknown>)[key] = after[key];
  return back;
}

/** Вторая ступень правила Zernio: текст и кнопки из меты правила; null — у правила её нет. */
export type SecondStep = (
  automationId: string,
) => Promise<{ text: string; buttons: CardButton[] } | null>;

/** Сколько после сообщения автоматизации «+» считается ответом на него (окно Instagram). */
export const AUTOMATION_MS = 24 * 60 * 60_000;

/**
 * Продавец ответил покупателю руками — бот 30 минут не отвечает на свободный
 * текст этого покупателя (как v3, Б3). Кнопки, «каталог», /start и чек — отвечает:
 * это явные команды, деньги и заказ покупателя паузу не ждут.
 */
export const SELLER_PAUSE_MS = 30 * 60_000;
/** Сколько после списка в Direct слова считаются ответом на него. */
export const LIST_HINT_MS = 30 * 60_000;

/** Сколько товаров выдачи поиска показываем и помним по номерам. */
export const FOUND_MAX = 20;

/** Один ответ на «не текст» (голосовое, фото вне оплаты) не чаще, чем раз в это время (как v3, Б6). */
export const NON_TEXT_WINDOW_MS = 10 * 60_000;

/**
 * Ссылка шлюза на оплату остатка заказа. null — выдать не получилось
 * (шлюз не настроен, не принимает валюту, не ответил). Адаптер канала
 * строит её из настроек продавца; ядро о ключах шлюзов не знает.
 */
export type PayLinker = (order: {
  orderId: string;
  no: number;
  kind: string;
  dueMinor: number;
  currency: string;
}) => Promise<string | null>;

/**
 * Кладёт байты чека в бакет payment-proofs. Путь — ключ объекта.
 * Ход сам в хранилище не ходит: без этой функции в базе остаётся только путь и хеш.
 */
export type SaveProof = (path: string, bytes: Uint8Array) => Promise<void>;

export type ShopTap =
  /** payload — метка из t.me/<бот>?start=<метка> (shop-hook, startTap). */
  | { kind: "start"; payload?: string }
  | { kind: "button"; data: string }
  | { kind: "text"; text: string }
  | { kind: "voice" }
  | { kind: "reaction" }
  | { kind: "photo"; bytes: Uint8Array }
  | { kind: "story"; productId: string }
  | { kind: "refresh" }
  /** Продавец ответил покупателю руками (исходящее Zernio): бот замолкает на время. */
  | { kind: "seller" }
  /**
   * Автоматизация Zernio написала покупателю в Direct по комментарию (решение
   * Якова 06.12: comment-to-DM шлёт Zernio, v4 сам не шлёт). Запоминаем правило:
   * «+» покупателя получит его вторую ступень.
   */
  | { kind: "automation"; automationId: string };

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
    draft.address ||
    draft.phone,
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

/**
 * «+» после сообщения правила Zernio: вторая ступень этого правила (текст и
 * кнопки из его меты); без ступени «+» идёт обычным путём. Один раз: память правила
 * стирается, следующий «+» — обычное слово.
 */
async function automationStep(
  input: {
    botId: string;
    channel: CardChannel;
    tap: ShopTap;
    secondStep?: SecondStep;
    now?: number;
  },
  memory: ShopMemory,
): Promise<ShopTurnResult | null> {
  const auto = memory.automation;
  if (!auto || input.channel !== "instagram" || input.tap.kind !== "text") return null;
  const now = input.now ?? Date.now();
  if (now - auto.at > AUTOMATION_MS) {
    delete memory.automation;
    return null;
  }
  if (!isPlusReply(input.tap.text)) return null;
  delete memory.automation;
  const step = input.secondStep ? await input.secondStep(auto.id) : null;
  if (!step) return null;
  return show(input.channel, memory, {
    screen: "product",
    text: step.text,
    buttons: step.buttons.slice(0, 3),
  });
}

/** Кнопки просмотра: не снимают разговор с человеком. */
const BROWSE_TAP = /^(?:nav:|open:|lesson:|lessons$|cart$|back$)/;

function quiet(memory: ShopMemory): ShopTurnResult {
  return { memory, delivery: null, silent: true };
}

const CHOICE_HEAD: Record<CardLang, string> = {
  ru: "Или напишите номер:",
  kk: "Немесе нөмірін жазыңыз:",
  en: "Or reply with a number:",
  uz: "Yoki raqamini yozing:",
};
/** Сколько номера шага оформления в Direct считаются ответом на него. */
export const CHOICE_MS = 30 * 60_000;

function show(channel: CardChannel, memory: ShopMemory, card: ShopCard): ShopTurnResult {
  const options = card.buttons.filter((b) => !b.webAppUrl && !b.url);
  if (
    channel !== "telegram" &&
    (card.screen === "checkout" || card.screen === "lesson") &&
    options.length > 3
  ) {
    memory.choices = { data: options.map((b) => b.data), at: Date.now() };
    const list = options.map((b, i) => `${i + 1}. ${b.label}`).join("\n");
    card = { ...card, text: `${card.text}\n\n${CHOICE_HEAD[langKey(memory)]}\n${list}` };
  } else {
    delete memory.choices;
  }
  return {
    memory,
    delivery: deliverPlan(channel, card, memory.messageId),
    silent: false,
  };
}

/** Номер варианта шага оформления, пока список свежий; иначе null. */
function pickedChoice(memory: ShopMemory, text: string, now: number): string | null {
  const c = memory.choices;
  if (!c || now - c.at > CHOICE_MS) return null;
  const m = /^\s*(\d{1,2})\s*[.)]?\s*$/.exec(text);
  if (!m) return null;
  return c.data[Number(m[1]) - 1] ?? null;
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
  /** Язык, если покупатель его ещё не выбрал: его язык или язык магазина (085, 9.11). */
  spoken?: string,
  /** Почему каталог вместо карточки (10.1, 10.3) — строка над списком. */
  notice?: keyof typeof OFFER_GONE,
): Promise<ShopTurnResult> {
  const lang = memory.draft.lang ?? spoken;
  const products = (await listProducts(db, botId)).filter((p) => p.status === "active");
  const page = Math.min(memory.page, Math.max(products.length - 1, 0));
  memory.page = page;
  delete memory.found;
  if (channel !== "telegram") {
    memory.listedAt = Date.now();
    delete memory.listHinted;
  }
  const names = await localNames(
    db,
    botId,
    products.map((p) => p.id),
    lang,
  );
  const card = catalogCard({
    items: products.map((p) => ({ id: p.id, title: names.get(p.id) ?? p.title })),
    page,
    lang: lang ?? "ru",
  });
  const key: CardLang = lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";
  const head = notice ? OFFER_GONE[notice][key] : "";
  return show(channel, memory, head ? { ...card, text: `${head}\n\n${card.text}` } : card);
}

/**
 * «С этим берут» (064) на языке покупателя; модуль upsell (без него пусто, как
 * core/upsell в v3). Нет функции в базе — сбой «v4 не подключён» (db.ts).
 */
async function relatedOf(
  db: V4Db,
  botId: string,
  productId: string,
  lang: string | null | undefined,
  mods: ShopModules,
): Promise<RelatedProduct[]> {
  if (!moduleOn(mods, "upsell")) return [];
  const related = await productLinks(db, botId, productId);
  const names = await localNames(
    db,
    botId,
    related.map((r) => r.id),
    lang,
  );
  return related.map((r) => ({ id: r.id, title: names.get(r.id) ?? r.title }));
}

/** Названия на языке покупателя (065). Языка нет — исходные. */
async function localNames(
  db: V4Db,
  botId: string,
  ids: string[],
  lang: string | null | undefined,
): Promise<Map<string, string>> {
  if (!lang || ids.length === 0) return new Map();
  return localTitles(db, botId, ids, lang);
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
    shop: Pick<CheckoutShop, "modules">;
  },
): Promise<ShopTurnResult> {
  const buyerId = await buyerOf(db, input);
  const made = await createOffer(db, {
    botId: input.botId,
    buyerId,
    productIds: [input.productId],
    mode: "live",
  });
  if (!made.ok && made.reason === "choose_variant") return chooseVariant(db, input);
  if (!made.ok)
    return catalog(
      db,
      input.botId,
      input.channel,
      input.memory,
      undefined,
      offerGoneKey(made.reason),
    );
  delete input.memory.variants;
  const lang = input.memory.draft.lang ?? "ru";
  input.memory.offerId = made.offer.offerId;
  input.memory.orderId = null;
  input.memory.draft = { ...emptyDraft(), lang: input.memory.draft.lang };
  const item = made.offer.items[0];
  const photo = await photoUrl(db, input.botId, input.productId, input.appUrl);
  const related = await relatedOf(
    db,
    input.botId,
    input.productId,
    input.memory.draft.lang,
    input.shop.modules,
  );
  const local = await localNames(db, input.botId, [input.productId], input.memory.draft.lang);
  const stock = await productStock(db, input.botId, input.productId);
  return show(
    input.channel,
    input.memory,
    productCard({
      title: local.get(input.productId) ?? item?.title ?? "",
      totalMinor: made.offer.totalMinor,
      currency: made.offer.currency,
      offerId: made.offer.offerId,
      lang,
      productId: input.productId,
      related,
      ...(stock ? { stock } : {}),
      ...(photo ? { photoUrl: photo } : {}),
      ...(input.shopBase ? { shopBase: input.shopBase } : {}),
    }),
  );
}

/**
 * Товар с вариантами (096): сам не продаётся — карточка «выберите вариант»,
 * кнопка на каждый вариант (в Direct — номера). Раньше покупателя молча
 * возвращало в каталог.
 */
async function chooseVariant(
  db: V4Db,
  input: Parameters<typeof openProduct>[1],
): Promise<ShopTurnResult> {
  const variants = (await listVariants(db, input.botId, input.productId)).filter(
    (v) => v.status === "active",
  );
  if (!variants.length) return catalog(db, input.botId, input.channel, input.memory);
  const local = await localNames(db, input.botId, [input.productId], input.memory.draft.lang);
  const title =
    local.get(input.productId) ??
    (await listProducts(db, input.botId)).find((p) => p.id === input.productId)?.title ??
    "";
  input.memory.variants = variants.slice(0, VARIANTS_MAX).map((v) => v.id);
  if (input.channel !== "telegram") {
    input.memory.listedAt = Date.now();
    delete input.memory.listHinted;
  }
  return show(
    input.channel,
    input.memory,
    variantsCard({
      title,
      items: variants.slice(0, VARIANTS_MAX).map((v) => ({ id: v.id, title: v.label })),
      lang: input.memory.draft.lang ?? "ru",
    }),
  );
}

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
  return {
    kind: row?.kind ?? null,
    details: row?.details ?? null,
    receipt: row?.receipt ?? null,
    askReceipt: memory.askReceipt === true,
    ...(link !== undefined ? { link } : {}),
  };
}

async function orderFace(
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
  // «Где мой заказ» и ввод промокода — модули тарифа (order_status, coupons):
  // без модуля строки трека и кнопки «Промокод» нет, уже применённый код виден.
  const track = moduleOn(mods, "order_status")
    ? await db.call("order_tracking", { p_bot_id: botId, p_order_id: memory.orderId })
    : [];
  const tracking = trackingOf(track[0]?.order_tracking);
  const found = await orderPromo(db, botId, memory.orderId);
  const promo = moduleOn(mods, "coupons") ? found : { ...found, can: false };
  if (!promo.can) memory.askPromo = false;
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
    });
  }
  return orderFace(db, input.botId, input.channel, input.memory, input.shop.modules);
}

/** Сколько отмена закрыта, пока шлюз ещё не ответил. Дольше — только живая ссылка. */
const PAY_LINK_HOLD_MS = 2 * 60_000;
const ORDER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ссылка шлюза по нажатию «Оплатить». Заказ закрыт, долга нет или способ —
 * перевод: ссылки нет. Выданная ссылка — строка pay_links на сутки
 * (пока она живёт, покупатель сам заказ не отменит: деньги могут прийти).
 */
async function payLinkFor(
  db: V4Db,
  botId: string,
  orderId: string,
  linker: PayLinker | undefined,
): Promise<string | null> {
  const money = await orderMoney(db, botId, orderId);
  const pay = (await db.call("order_pay", { p_bot_id: botId, p_order_id: orderId }))[0]
    ?.order_pay as { kind?: string | null } | null | undefined;
  const kind = pay?.kind;
  if (!money || !linker || !kind || kind === "transfer" || !(money.dueMinor > 0)) return null;
  const status = await db.call("order_status", { p_bot_id: botId, p_order_id: orderId });
  if (status[0]?.order_status !== "open") return null;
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
    url = await linker({
      orderId,
      no: money.no,
      kind,
      dueMinor: money.dueMinor,
      currency: money.currency,
    });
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
async function typedPromo(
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

function cardLang(lang: string): CardLang {
  return lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";
}

/** Процент скидки за приглашение: настройка продавца 1–100, иначе 10 (как v3). */
async function referralPercent(referral: ShopReferral | undefined): Promise<number> {
  const n = referral ? await referral.percent() : 10;
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : 10;
}

/** «Пригласить друга» словами: своя ссылка ref_<telegram id> и сколько друзей пришло. */
async function inviteTurn(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    memory: ShopMemory;
    referral?: ShopReferral;
  },
): Promise<ShopTurnResult | null> {
  const bot = input.referral?.botUsername?.replace(/^@/, "");
  if (input.channel !== "telegram" || !bot || !/^\d{1,20}$/.test(input.chatId)) return null;
  const buyerId = await buyerOf(db, input);
  const stats = (
    await db.call("referral_stats", { p_bot_id: input.botId, p_buyer_id: buyerId })
  )[0];
  const percent = await referralPercent(input.referral);
  const l = cardLang(await spokenLang(db, input));
  return show(input.channel, input.memory, {
    screen: "catalog",
    text: WORD_TEXTS.REF_LINK[l]
      .replace("{link}", `https://t.me/${bot}?start=ref_${input.chatId}`)
      .replace("{percent}", String(percent))
      .replace("{came}", String(Number(stats?.came ?? 0)))
      .replace("{bought}", String(Number(stats?.bought ?? 0))),
    buttons: [],
  });
}

function langKey(memory: ShopMemory): CardLang {
  const l = memory.draft.lang;
  return l === "kk" || l === "en" || l === "uz" ? l : "ru";
}

/** Путь чека в бакете. Пустые байты не пишем. Сбой хранения — исключение, строка чека не создаётся. */
async function keepProof(
  save: SaveProof | undefined,
  botId: string,
  bytes: Uint8Array,
): Promise<{ path: string; fingerprint: string } | null> {
  if (bytes.byteLength === 0) return null;
  const fingerprint = sha256Hex(bytes);
  const path = `${botId}/receipt-${fingerprint}`;
  if (save) await save(path, bytes);
  return { path, fingerprint };
}

/** Короткая реплика — поиск по названию: один товар открывается, несколько — списком. */
/**
 * «Хочу приобрести #кпп»: товар, у которого метка в ключевых словах. Один —
 * карточка товара, несколько — список с номерами. Нет совпадения — null.
 */
async function byTag(
  db: V4Db,
  input: Omit<Parameters<typeof openProduct>[1], "productId">,
  memory: ShopMemory,
  text: string,
): Promise<ShopTurnResult | null> {
  const found = new Map<string, string>();
  for (const tag of hashTags(text)) {
    const rows = await db.call("products_by_tag", { p_bot_id: input.botId, p_tag: tag });
    const list = rows[0]?.products_by_tag;
    if (Array.isArray(list))
      for (const p of list as Array<{ id: unknown; title: unknown }>)
        found.set(String(p.id), String(p.title));
  }
  if (found.size === 0) return null;
  if (found.size === 1) return openProduct(db, { ...input, productId: [...found.keys()][0]! });
  return showFound(
    input.channel,
    memory,
    [...found].map(([id, title]) => ({ id, title })),
  );
}

/** Выдача поиска или метки: номера в ней потом читаются как номера этой выдачи (cart). */
function showFound(
  channel: CardChannel,
  memory: ShopMemory,
  items: { id: string; title: string }[],
): ShopTurnResult {
  memory.found = items.slice(0, FOUND_MAX).map((it) => it.id);
  memory.listedAt = Date.now();
  delete memory.listHinted;
  return show(
    channel,
    memory,
    foundCard({ items: items.slice(0, FOUND_MAX), lang: memory.draft.lang ?? "ru" }),
  );
}

async function search(
  db: V4Db,
  input: Omit<Parameters<typeof openProduct>[1], "productId">,
  memory: ShopMemory,
  text: string,
): Promise<ShopTurnResult | null> {
  const words = searchWords(text);
  if (!words) return null;
  const hits = (await listProducts(db, input.botId)).filter(
    (p) => p.status === "active" && titleMatches(p.title, words),
  );
  if (hits.length === 0) return null;
  if (hits.length === 1) return openProduct(db, { ...input, productId: hits[0]!.id });
  return showFound(
    input.channel,
    memory,
    hits.map((p) => ({ id: p.id, title: p.title })),
  );
}

/** Товары и сумма открытого предложения; закрытое, просроченное или чужое — null. */
async function offerHead(
  db: V4Db,
  input: { botId: string; channel: CardChannel; chatId: string; memory: ShopMemory },
  memory: ShopMemory,
): Promise<string | null> {
  if (!memory.offerId) return null;
  const buyerId = memory.buyerId ?? (await buyerOf(db, input));
  const peek = await peekOffer(db, { botId: input.botId, buyerId, offerId: memory.offerId });
  if (!peek.ok || peek.state !== "open") return null;
  const titles = new Map((await listProducts(db, input.botId)).map((p) => [p.id, p.title]));
  const names = peek.productIds.map((id) => titles.get(id)).filter((t): t is string => !!t);
  return names.length ? offerHeadLine(names, peek.totalMinor, peek.currency) : null;
}

/** «1, 3» — корзина из товаров каталога с этими номерами одним предложением. */
async function cart(
  db: V4Db,
  input: Omit<Parameters<typeof openProduct>[1], "productId">,
  memory: ShopMemory,
  text: string,
): Promise<ShopTurnResult | null> {
  if (!/\d/.test(text)) return null;
  const active = (await listProducts(db, input.botId)).filter((p) => p.status === "active");
  // После выдачи поиска номера — номера этой выдачи (одна функция «что значит номер»).
  const fresh = memory.listedAt !== undefined && Date.now() - memory.listedAt < LIST_HINT_MS;
  const byId = new Map(active.map((p) => [p.id, p]));
  const products =
    fresh && memory.found?.length
      ? memory.found.map((id) => byId.get(id)).filter((p): p is (typeof active)[number] => !!p)
      : active;
  // Direct: после списка один номер — карточка этого товара (как v3 «напишите номер»).
  const single = /^\s*(\d{1,3})\s*$/.exec(text);
  // Номер после «выберите вариант» — вариант, а не товар каталога.
  if (single && fresh && memory.variants?.length) {
    const id = memory.variants[Number(single[1]) - 1];
    if (id) return openProduct(db, { ...input, productId: id });
  }
  if (single && fresh && (input.channel !== "telegram" || memory.found?.length)) {
    const n = Number(single[1]);
    const product = products[n - 1];
    if (product) return openProduct(db, { ...input, productId: product.id });
  }
  const picked = pickNumbers(text, products.length);
  if (!picked) return null;
  return offerOf(
    db,
    input,
    memory,
    picked.map((n) => products[n - 1]!.id),
  );
}

/**
 * «Как в прошлый раз»: товары последнего оплаченного заказа одним предложением.
 * Оплаченных нет — честный ответ и каталог, а не тишина.
 */
async function reorder(
  db: V4Db,
  input: Omit<Parameters<typeof openProduct>[1], "productId">,
  memory: ShopMemory,
): Promise<ShopTurnResult> {
  const buyerId = await buyerOf(db, input);
  const rows = await db.call("last_paid_products", {
    p_bot_id: input.botId,
    p_buyer_id: buyerId,
  });
  const raw = rows[0]?.last_paid_products;
  const ids = Array.isArray(raw) ? raw.map(String) : [];
  if (ids.length) return offerOf(db, input, memory, ids);
  const list = await catalog(db, input.botId, input.channel, memory);
  const plan = list.delivery;
  if (plan)
    plan.card = { ...plan.card, text: `${NO_REORDER[langKey(memory)]}\n\n${plan.card.text}` };
  return list;
}

/**
 * «Купить» по цифровому товару, который покупатель только что получил или чей
 * чек уже на проверке: второй заказ не создаётся (Копилка #221/#222). Сказали
 * один раз — повтор молчит. null — можно покупать.
 */
async function ownedGuard(
  db: V4Db,
  input: Omit<Parameters<typeof openProduct>[1], "productId">,
  memory: ShopMemory,
  productId: string,
): Promise<ShopTurnResult | null> {
  const buyerId = await buyerOf(db, input);
  const rows = await db.call("owned_order", {
    p_bot_id: input.botId,
    p_buyer_id: buyerId,
    p_product_id: productId,
  });
  const hit = rows[0]?.owned_order as { no?: unknown; state?: unknown } | null | undefined;
  if (!hit || (hit.state !== "fulfilled" && hit.state !== "paid" && hit.state !== "review"))
    return null;
  const key = `${productId}:${String(hit.no)}:${hit.state}`;
  if (memory.ownedKey === key) return quiet(memory);
  memory.ownedKey = key;
  return show(input.channel, memory, {
    screen: "catalog",
    text: OWNED[hit.state][langKey(memory)].replace("{no}", String(hit.no)),
    buttons: [],
  });
}

/** Одно предложение на эти товары: карточка корзины с итогом. */
async function offerOf(
  db: V4Db,
  input: Omit<Parameters<typeof openProduct>[1], "productId">,
  memory: ShopMemory,
  productIds: string[],
): Promise<ShopTurnResult> {
  const buyerId = await buyerOf(db, input);
  const made = await createOffer(db, {
    botId: input.botId,
    buyerId,
    productIds,
    mode: "live",
  });
  if (!made.ok)
    return catalog(db, input.botId, input.channel, memory, undefined, offerGoneKey(made.reason));
  memory.offerId = made.offer.offerId;
  memory.orderId = null;
  memory.draft = { ...emptyDraft(), lang: memory.draft.lang };
  return show(
    input.channel,
    memory,
    cartCard({
      items: made.offer.items,
      totalMinor: made.offer.totalMinor,
      currency: made.offer.currency,
      offerId: made.offer.offerId,
      lang: memory.draft.lang ?? "ru",
    }),
  );
}

/** Уроки ученика в чате (069). */
function lessonsOf(db: V4Db, botId: string, buyerId: string): Promise<BuyerLesson[]> {
  return buyerLessons(db, botId, buyerId);
}

async function lessonsTurn(
  db: V4Db,
  input: Parameters<typeof shopTurn>[1],
  memory: ShopMemory,
  action:
    { kind: "list" } | { kind: "open"; lessonId: string } | { kind: "done"; lessonId: string },
): Promise<ShopTurnResult> {
  const buyerId = await buyerOf(db, input);
  const spoken = await spokenLang(db, input);
  const lang: CardLang = spoken === "kk" || spoken === "en" || spoken === "uz" ? spoken : "ru";
  if (action.kind === "list")
    return show(
      input.channel,
      memory,
      lessonsCard(await lessonsOf(db, input.botId, buyerId), lang, input.shop.timezone),
    );
  let lessons = await lessonsOf(db, input.botId, buyerId);
  let lesson = lessons.find((l) => l.lessonId === action.lessonId) ?? null;
  // Открытый по дате урок открывается и при неотмеченном предыдущем (17.1, как v3):
  // раньше покупатель упирался в «сначала предыдущий», хотя продавец открыл дату сам.
  let note: string | undefined =
    lesson?.open && action.kind !== "done" && earlierUndone(lessons, lesson)
      ? lessonAheadNote(lang)
      : undefined;
  if (action.kind === "done") {
    const r = await completeFromChat(db, {
      botId: input.botId,
      buyerId,
      lessonId: action.lessonId,
    });
    if (r === "ok" || r === "already") note = `✓ ${lessonMarked(lang)}`;
    lessons = await lessonsOf(db, input.botId, buyerId);
    lesson = lessons.find((l) => l.lessonId === action.lessonId) ?? null;
  }
  // Длинный конспект обрывается в пузыре: свежая ссылка в кабинет, где он целиком (17.2).
  let fullUrl: string | undefined;
  if (lesson?.open && input.appUrl && lessonCut(lesson, input.channel)) {
    const link = await issueCabinetLink(db, input.botId, buyerId);
    fullUrl = `${input.appUrl.replace(/\/$/, "")}/c/${input.botId}/${link.token}`;
  }
  return show(
    input.channel,
    memory,
    lessonChatCard(lesson, lang, input.channel, note, input.shop.timezone, fullUrl),
  );
}

/**
 * Метка /start (как v3, channels/telegram/update/start.ts): первая метка — источник
 * покупателя (одна запись, повтор не затирает); `ref_<telegram id>` — приглашение
 * друга (бонус потом только за оплаченный заказ, 077); `p_<товар>` — сразу карточка
 * товара. Возвращает ход, если метка сама его определила, иначе null (обычный /start).
 */
async function startPayload(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    shopBase?: string;
    appUrl?: string;
    memory: ShopMemory;
    payload: string;
    shop: Pick<CheckoutShop, "modules">;
    referral?: ShopReferral;
  },
): Promise<ShopTurnResult | null> {
  const buyerId = input.memory.buyerId ?? (await buyerOf(db, input));
  await db.call("note_first_source", {
    p_bot_id: input.botId,
    p_buyer_id: buyerId,
    p_source: input.payload,
  });
  const ref = /^ref_(\d{1,20})$/.exec(input.payload);
  if (ref && input.channel === "telegram" && ref[1] !== input.chatId) {
    // Реферальная программа — модуль referral: без него метка только источник.
    if (!moduleOn(input.shop.modules, "referral")) return null;
    const percent = await referralPercent(input.referral);
    const rows = await db.call("referral_join", {
      p_bot_id: input.botId,
      p_friend_id: buyerId,
      p_channel: "telegram",
      p_external_id: ref[1],
      p_percent: percent,
    });
    const code = rows[0]?.referral_join;
    // Не новый покупатель, своя ссылка или повтор — обычный /start.
    if (typeof code !== "string" || !code) return null;
    const l = cardLang(await spokenLang(db, input));
    return show(input.channel, input.memory, {
      screen: "catalog",
      text: WORD_TEXTS.REF_WELCOME[l].replace("{code}", code).replace("{percent}", String(percent)),
      buttons: [{ label: CATALOG[l], data: "cart" }],
    });
  }
  const giveawayId = giveawayFromStart(input.payload);
  if (giveawayId) {
    // Розыгрыш — модуль giveaways: без него метка только источник, обычный /start.
    if (!moduleOn(input.shop.modules, "giveaways")) return null;
    const outcome = await enterGiveaway(db, {
      botId: input.botId,
      giveawayId,
      buyerId,
      channel: input.channel,
    });
    const g = outcome === "not_found" ? null : await publicGiveaway(db, input.botId, giveawayId);
    const lang = await spokenLang(db, input);
    return show(
      input.channel,
      input.memory,
      giveawayCard({
        outcome,
        lang,
        ...(g
          ? { title: g.title, prize: g.prize, conditions: g.conditions, endsAt: g.endsAt }
          : {}),
      }),
    );
  }
  const product = /^p_([0-9a-f-]{36})$/i.exec(input.payload);
  if (product) return openProduct(db, { ...input, productId: product[1]!.toLowerCase() });
  return null;
}

/**
 * Заблокированный продавцом покупатель (055): на любом ходе — не только на /start —
 * один ответ «вы заблокированы» с кнопкой «написать продавцу». Можно: эта кнопка
 * («human»), обновление заказа и чек по уже открытому заказу (деньги не теряем).
 * На слова и фото ответ не чаще раза в 10 минут, дальше тишина.
 */
async function blockedTurn(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    memory: ShopMemory;
    tap: ShopTap;
    now?: number;
  },
): Promise<ShopTurnResult | null> {
  const { tap, memory } = input;
  if (tap.kind === "button" && tap.data === "human") return null;
  if (tap.kind === "photo" && memory.orderId) return null;
  if (!["start", "button", "text", "photo", "story"].includes(tap.kind)) return null;
  const buyerId = memory.buyerId ?? (await buyerOf(db, input));
  if (!(await buyerIsBlocked(db, input.botId, buyerId))) return null;
  const now = input.now ?? Date.now();
  const typed = tap.kind === "text" || tap.kind === "photo";
  if (typed && memory.blockedAt && now - memory.blockedAt < NON_TEXT_WINDOW_MS)
    return quiet(memory);
  memory.blockedAt = now;
  if (tap.kind === "start") memory.handoff = false;
  const lang = await spokenLang(db, input);
  return {
    memory,
    delivery: deliverPlan(
      input.channel,
      { screen: "catalog", text: blockedText(lang), buttons: [blockedButton(lang)] },
      memory.messageId,
    ),
    silent: false,
  };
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
    payLink?: PayLinker;
    /** Номер события. Повтор того же номера карточку воронки второй раз не шлёт. */
    eventId?: string;
    /** Часы для окна «не текст» (тесты). */
    now?: number;
    /** Вторая ступень правила Zernio (Instagram). */
    secondStep?: SecondStep;
    /** Файл чека в Storage. В книгу пишется путь и хеш, не hex байтов. */
    saveProof?: SaveProof;
    /** «Пригласи друга» (095): имя бота и процент продавца. */
    referral?: ShopReferral;
  },
): Promise<ShopTurnResult> {
  const memory = input.memory;
  if (input.tap.kind === "reaction") return quiet(memory);
  if (input.tap.kind === "automation") {
    memory.automation = { id: input.tap.automationId, at: input.now ?? Date.now() };
    return quiet(memory);
  }
  if (input.tap.kind === "seller") {
    memory.sellerAt = input.now ?? Date.now();
    return quiet(memory);
  }
  if (input.tap.kind === "voice") {
    // Тому, с кем бот не говорил, — тишина (пишет продавцу лично); три голосовых подряд — один ответ.
    const now = input.now ?? Date.now();
    if (!memory.messageId) return quiet(memory);
    if (memory.nonTextAt && now - memory.nonTextAt < NON_TEXT_WINDOW_MS) return quiet(memory);
    memory.nonTextAt = now;
    return {
      memory,
      delivery: deliverPlan(input.channel, voiceCard(memory.draft.lang ?? "ru"), null),
      silent: false,
    };
  }
  if (input.tap.kind === "refresh")
    return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
  const blocked = await blockedTurn(db, input);
  if (blocked) return blocked;
  if (input.tap.kind === "start") {
    memory.handoff = false;
    const payload = input.tap.payload;
    if (payload) {
      const opened = await startPayload(db, { ...input, payload });
      if (opened) return opened;
    }
    const lang = await spokenLang(db, input);
    const run = await funnelIf(input.shop.modules, db, {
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
    return catalog(db, input.botId, input.channel, memory, lang);
  }
  if (input.tap.kind === "story") {
    const lang = await spokenLang(db, input);
    const run = await funnelIf(input.shop.modules, db, {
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
    // Сначала файл в Storage, потом путь в деле или в чеке. Hex в RPC не кладём:
    // большое фото удваивалось и роняло запрос, а путь без бакета был пустой полкой.
    const proof = await keepProof(input.saveProof, input.botId, input.tap.bytes);
    if (!memory.orderId) {
      // Фото вне оплаты: продавцу дело (одно на покупателя), покупателю «передал продавцу».
      // Файл уже в бакете; повтор в те же 10 минут молчит, но байты и путь в событии дела остаются.
      const now = input.now ?? Date.now();
      const buyerId = await buyerOf(db, input);
      await openCase(db, {
        botId: input.botId,
        kind: "seller_request",
        dedupeKey: `photo:${buyerId}`,
        by: input.channel,
        buyerId,
        detail: {
          reason: "photo_no_order",
          channel: input.channel,
          ...(proof ? { storagePath: proof.path } : {}),
        },
      });
      if (memory.nonTextAt && now - memory.nonTextAt < NON_TEXT_WINDOW_MS) return quiet(memory);
      memory.nonTextAt = now;
      return {
        memory,
        delivery: deliverPlan(
          input.channel,
          { screen: "catalog", text: PHOTO_TO_SELLER[langKey(memory)], buttons: [] },
          null,
        ),
        silent: false,
      };
    }
    if (!proof) return quiet(memory);
    const seen = await db.call("receipt_seen", {
      p_bot_id: input.botId,
      p_fingerprint: proof.fingerprint,
    });
    if (seen[0]?.receipt_seen === true) {
      // Тот же файл: пересланный чужой чек или скрин на второй заказ. Книгу не трогаем,
      // но и не молчим: покупателю — что чек уже есть, продавцу — дело (14.4).
      await openCase(db, {
        botId: input.botId,
        kind: "seller_request",
        dedupeKey: `receipt-repeat:${memory.orderId}:${proof.fingerprint}`,
        by: input.channel,
        buyerId: await buyerOf(db, input),
        orderId: memory.orderId,
        detail: { reason: "receipt_repeat", channel: input.channel, storagePath: proof.path },
      });
      const face = await orderFace(db, input.botId, input.channel, memory, input.shop.modules);
      if (!face.delivery) return face;
      const card = face.delivery.card;
      return {
        ...face,
        delivery: {
          op: "send",
          card: { ...card, text: `${RECEIPT_REPEAT[langKey(memory)]}\n\n${card.text}` },
        },
      };
    }
    const saved = await submitReceipt(db, {
      botId: input.botId,
      orderId: memory.orderId,
      storagePath: proof.path,
      fingerprint: proof.fingerprint,
      by: input.channel,
    });
    if (saved.ok) memory.askReceipt = false;
    return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
  }
  if (input.tap.kind === "text") {
    if (memory.handoff) return quiet(memory);
    const step = await automationStep(input, memory);
    if (step) return step;
    const choice = pickedChoice(memory, input.tap.text, input.now ?? Date.now());
    if (choice) return shopTurn(db, { ...input, tap: { kind: "button", data: choice } });
    const view = checkoutView(memory.draft, input.shop);
    if (view.needText) {
      const next = typeCheckout(memory.draft, input.tap.text, input.shop);
      memory.draft = next.draft;
      if (next.done && memory.offerId) return place(db, input);
      return show(input.channel, memory, next.card);
    }
    const text = input.tap.text;
    const sellerTalking =
      memory.sellerAt !== undefined &&
      (input.now ?? Date.now()) - memory.sellerAt < SELLER_PAUSE_MS;
    if (sellerTalking && !isCatalogWord(text)) return quiet(memory);
    const spoken = memory.offerId && view.needLang ? languageWord(text) : null;
    if (spoken) {
      const next = pressCheckout(memory.draft, `lang:${spoken}`, input.shop);
      memory.draft = next.draft;
      if (next.done) return place(db, input);
      return show(input.channel, memory, next.card);
    }
    if (isHumanCallWord(text)) {
      await buyerOf(db, input);
      await rememberHuman(db, input.botId, memory);
      return show(input.channel, memory, {
        screen: "catalog",
        text: HUMAN_REPLY[langKey(memory)],
        buttons: [],
      });
    }
    if (isCatalogWord(text)) return catalog(db, input.botId, input.channel, memory);
    if (isLessonsWord(text)) return lessonsTurn(db, input, memory, { kind: "list" });
    if (isReorderWord(text)) return reorder(db, input, memory);
    if (isInviteWord(text) && moduleOn(input.shop.modules, "referral")) {
      const invite = await inviteTurn(db, input);
      if (invite) return invite;
    }
    const tagged = await byTag(db, input, memory, text);
    if (tagged) return tagged;
    if (memory.orderId) {
      const promo = await typedPromo(
        db,
        input.botId,
        memory,
        text,
        input.channel,
        input.shop.modules,
      );
      if (promo) return promo;
    }
    // «Есть промокод» словами (разбор 33.4): в открытом заказе — поле промокода,
    // без заказа — как его ввести. Модуля coupons нет — слово идёт дальше.
    if (isPromoWord(text) && moduleOn(input.shop.modules, "coupons")) {
      if (memory.orderId) {
        if ((await orderPromo(db, input.botId, memory.orderId)).can) {
          memory.askPromo = true;
          memory.askReceipt = false;
          return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
        }
      } else {
        return show(input.channel, memory, {
          screen: "catalog",
          text: WORD_TEXTS.PROMO_HOW[langKey(memory)],
          buttons: [],
        });
      }
    }
    if (memory.orderId && isPaidReport(text)) {
      memory.askReceipt = true;
      return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
    }
    const lang = await spokenLang(db, input);
    const run = await funnelIf(input.shop.modules, db, {
      botId: input.botId,
      channel: input.channel,
      chatId: input.chatId,
      triggerKind: "keyword",
      triggerValue: text,
      windowOpen: inboundOpen(input),
      lang,
      messageId: memory.messageId,
      eventId: input.eventId ?? input.chatId,
    });
    const hit = fromLaunch(memory, run);
    if (hit) return hit;
    const basket = await cart(db, input, memory, text);
    if (basket) return basket;
    const found = await search(db, input, memory, text);
    if (found) return found;
    // «У меня сертификат» (33.4): товара с таким словом нет — сертификат применяет
    // продавец (redeem_gift в панели), зовём его так же, как «позовите человека».
    if (isGiftWord(text) && moduleOn(input.shop.modules, "gift_certificates")) {
      await buyerOf(db, input);
      await rememberHuman(db, input.botId, memory);
      return show(input.channel, memory, {
        screen: "catalog",
        text: WORD_TEXTS.GIFT_TO_SELLER[langKey(memory)],
        buttons: [],
      });
    }
    // Direct: список был недавно, а покупатель написал словами — одна подсказка про
    // номер; дальше слова — продавцу (v3: Копилка 09.10, AATeach 12.10).
    // Заказ уже открыт (ждём оплату или чек) — список устарел, слова идут продавцу.
    if (
      input.channel !== "telegram" &&
      !memory.orderId &&
      memory.listedAt !== undefined &&
      !memory.listHinted &&
      (input.now ?? Date.now()) - memory.listedAt < LIST_HINT_MS
    ) {
      memory.listHinted = true;
      return show(input.channel, memory, {
        screen: "catalog",
        text: LIST_HINT[langKey(memory)],
        buttons: [],
      });
    }
    // Telegram: продавец не видит переписку бота. Вопрос без ответа — ему дело,
    // ответ — «reply:<дело> текст» из чата уведомлений. В Instagram и WhatsApp
    // продавец видит Direct сам, там дела не заводим (как v3).
    if (input.channel === "telegram" && memory.messageId) {
      const buyerId = await buyerOf(db, input);
      await openCase(db, {
        botId: input.botId,
        kind: "seller_request",
        dedupeKey: `text:${buyerId}`,
        by: input.channel,
        buyerId,
        ...(memory.orderId ? { orderId: memory.orderId } : {}),
        detail: { reason: "buyer_text", channel: input.channel, text: text.slice(0, 500) },
      });
    }
    return quiet(memory);
  }
  const data = input.tap.data;
  // Разговор с человеком снимает только шаг к покупке (купить, оформление, оплата).
  // Листание каталога, карточка, уроки со старого сообщения отвечают, но слова
  // покупателя по-прежнему идут продавцу (разбор 06.12, 8.5).
  if (data !== "human" && !BROWSE_TAP.test(data)) memory.handoff = false;
  if (data.startsWith("nav:")) {
    memory.page = Number(data.slice(4)) || 0;
    return catalog(db, input.botId, input.channel, memory);
  }
  if (data.startsWith("v4buy:")) {
    // «Купить» под карточкой второй ступени Direct: сразу оформление этого товара.
    const owned = await ownedGuard(db, input, memory, data.slice(6));
    if (owned) return owned;
    const opened = await openProduct(db, {
      ...input,
      productId: data.slice(6),
      ...(input.appUrl ? { appUrl: input.appUrl } : {}),
    });
    if (!memory.offerId) return opened;
    const view = checkoutView(memory.draft, input.shop).card;
    const head = await offerHead(db, input, memory);
    return show(input.channel, memory, head ? { ...view, text: `${head}\n\n${view.text}` } : view);
  }
  if (data === "lessons") return lessonsTurn(db, input, memory, { kind: "list" });
  if (data.startsWith("lesson:"))
    return lessonsTurn(db, input, memory, { kind: "open", lessonId: data.slice(7) });
  if (data.startsWith("ldone:"))
    return lessonsTurn(db, input, memory, { kind: "done", lessonId: data.slice(6) });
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
    return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
  }
  if (data === "promo" && memory.orderId && moduleOn(input.shop.modules, "coupons")) {
    memory.askPromo = true;
    memory.askReceipt = false;
    return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
  }
  if (data === "receipt" && memory.orderId) {
    memory.askReceipt = true;
    return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
  }
  const payOrder =
    data === "paynow" ? memory.orderId : data.startsWith("paynow:") ? data.slice(7) : null;
  if (payOrder && ORDER_UUID.test(payOrder)) {
    // Счёт из чата несёт id заказа. Чужой id не переключает память и не держит отмену.
    const buyerId = await buyerOf(db, input);
    const own = await db.call("order_for_buyer", {
      p_bot_id: input.botId,
      p_order_id: payOrder,
      p_buyer_id: buyerId,
    });
    if (own[0]?.order_for_buyer !== true)
      return memory.orderId
        ? orderFace(db, input.botId, input.channel, memory, input.shop.modules)
        : catalog(db, input.botId, input.channel, memory);
    memory.orderId = payOrder;
    return orderFace(
      db,
      input.botId,
      input.channel,
      memory,
      input.shop.modules,
      await payLinkFor(db, input.botId, payOrder, input.payLink),
    );
  }
  if (data === "human") {
    await buyerOf(db, input);
    await rememberHuman(db, input.botId, memory);
    if (memory.orderId)
      return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
    return show(input.channel, memory, checkoutView(memory.draft, input.shop).card);
  }
  if (data.startsWith("offer:")) {
    const peek = await peekOffer(db, {
      botId: input.botId,
      buyerId: await buyerOf(db, input),
      offerId: data.slice(6).toUpperCase(),
    });
    if (peek.ok && peek.productIds.length === 1) {
      const owned = await ownedGuard(db, input, memory, peek.productIds[0]!);
      if (owned) return owned;
    }
    memory.offerId = data.slice(6).toUpperCase();
    const ready = checkoutView(memory.draft, input.shop);
    if (ready.done) return place(db, input);
    // Одно сообщение: что покупаем и первый шаг оформления (как в v3, экзамен 02.12).
    const head = await offerHead(db, input, memory);
    const card = head ? { ...ready.card, text: `${head}\n\n${ready.card.text}` } : ready.card;
    return show(input.channel, memory, card);
  }
  if (data.startsWith("f:")) {
    const lang = await spokenLang(db, input);
    const run = await funnelIf(input.shop.modules, db, {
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
