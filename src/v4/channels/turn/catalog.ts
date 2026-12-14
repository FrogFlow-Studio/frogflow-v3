/**
 * Каталог, карточка товара, поиск, метки, корзина, повтор заказа.
 */

import { productBundle } from "../../core/bundle-product";
import { productRating } from "../../core/reviews";
import { offerBadge, offerBadgeLine } from "../../core/limited-offers";
import { quizOf } from "../../core/quiz";
import { CATALOG, WORD_TEXTS } from "../buyer-texts";
import { categoryLevel, listCategories, parentOf } from "../../core/categories";
import { listVariants } from "../../seller/variants";
import { productCircle } from "../../seller/media-rates";
import { imagePath } from "@/core/catalog/image-url";
import type { V4Db } from "../../core/db";
import { listProducts, productStock } from "../../core/platform";
import { createOffer, peekOffer } from "../../seller/offers";
import { cartProductIds, markCartOffered, readCart } from "../../core/cart/cart";
import { productLinks, type RelatedProduct } from "../../seller/product-links";
import { localTitles } from "../../seller/product-texts";
import {
  cartCard,
  catalogCard,
  catalogPages,
  foundCard,
  offerHeadLine,
  sectionsCard,
  productCard,
  variantsCard,
  type CardChannel,
  type CardLang,
  type ShopCard,
} from "../card";
import {
  hashTags,
  MY_ORDERS,
  NO_REORDER,
  ORDER_STATE_WORD,
  OFFER_GONE,
  offerGoneKey,
  OWNED,
  pickNumbers,
  searchWords,
  titleMatches,
} from "../words";
import { emptyDraft, type CheckoutShop } from "../checkout-card";
import {
  ShopModules,
  ShopReferral,
  moduleOn,
  VARIANTS_MAX,
  ShopMemory,
  LIST_HINT_MS,
  FOUND_MAX,
  ShopTurnResult,
} from "./memory";
import { spokenLang, quiet, show, buyerOf, cardLang, referralPercent, langKey } from "./common";

export async function catalog(
  db: V4Db,
  botId: string,
  channel: CardChannel,
  memory: ShopMemory,
  /** Язык, если покупатель его ещё не выбрал: его язык или язык магазина (085, 9.11). */
  spoken?: string,
  /** Почему каталог вместо карточки (10.1, 10.3) — строка над списком. */
  notice?: keyof typeof OFFER_GONE,
  /** Модуль quiz у магазина (126): кнопка «Подобрать товар», если квиз задан. */
  withQuiz?: boolean,
): Promise<ShopTurnResult> {
  const lang = memory.draft.lang ?? spoken;
  const products = (await listProducts(db, botId)).filter((p) => p.status === "active");
  delete memory.found;
  if (channel !== "telegram") {
    memory.listedAt = Date.now();
    delete memory.listHinted;
  }
  // Разделы (153): есть видимые с товарами — каталог по разделам; номер товара
  // везде его номер во всём каталоге, поэтому «1, 3» значит одно и то же.
  const categories = await listCategories(db, botId);
  const ids = products.map((p) => p.id);
  let at = memory.cat?.id ?? null;
  if (at && !categories.some((c) => c.id === at && c.visible)) {
    delete memory.cat;
    at = null;
  }
  let level = categories.length ? categoryLevel(categories, ids, at) : null;
  if (at && level && level.cats.length === 0 && level.products.length === 0) {
    delete memory.cat;
    at = null;
    level = categoryLevel(categories, ids, null);
  }
  if (!at && level && level.cats.length === 0) level = null;
  if (!level) delete memory.cat;
  const shown = level ? level.products : ids;
  const page = Math.min(memory.page, catalogPages(shown.length) - 1);
  memory.page = page;
  const names = await localNames(db, botId, shown, lang);
  const titles = new Map(products.map((p) => [p.id, p.title]));
  const numberOf = new Map(ids.map((id, i) => [id, i + 1]));
  const key: CardLang = lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";
  const head = notice ? OFFER_GONE[notice][key] : "";
  const withHead = (card: ShopCard) => (head ? { ...card, text: `${head}\n\n${card.text}` } : card);
  const catName = at ? categories.find((c) => c.id === at)?.name : undefined;
  // «⬅️ Разделы»: из «Других товаров» — к разделам этого уровня, из раздела — к родителю.
  const up = memory.cat?.rest
    ? `cat:${at ?? "root"}`
    : at
      ? `cat:${parentOf(categories, at) ?? "root"}`
      : undefined;
  if (level && channel !== "telegram" && level.cats.length > 0 && !memory.cat?.rest) {
    const card = sectionsCard({
      cats: level.cats,
      ...(level.products.length ? { rest: `cat:rest:${at ?? "root"}` } : {}),
      ...(up ? { up } : {}),
      ...(catName ? { head: catName } : {}),
      lang: lang ?? "ru",
    });
    const list = card.buttons.map((b, i) => `${i + 1}. ${b.label}`).join("\n");
    const result = show(channel, memory, withHead({ ...card, text: `${card.text}\n${list}` }));
    result.memory.choices = { data: card.buttons.map((b) => b.data), at: Date.now() };
    return result;
  }
  // Общая корзина с Mini App (115) — только в Telegram: Mini App есть только там.
  const basket =
    channel === "telegram" && memory.buyerId
      ? (await readCart(db, botId, memory.buyerId)).lines.reduce((n, l) => n + l.qty, 0)
      : 0;
  const card = catalogCard({
    items: shown.map((id) => ({
      id,
      title: names.get(id) ?? titles.get(id) ?? "",
      ...(level ? { no: numberOf.get(id)! } : {}),
    })),
    page,
    lang: lang ?? "ru",
    ...(basket > 0 ? { basket } : {}),
    ...(!at && withQuiz && (await quizOf(db, botId)).questions.length > 0 ? { quiz: true } : {}),
    ...(level && channel === "telegram" && !memory.cat?.rest ? { cats: level.cats } : {}),
    ...(catName ? { head: catName } : {}),
    ...(up ? { up } : {}),
  });
  return show(channel, memory, withHead(card));
}

/**
 * «С этим берут» (064) на языке покупателя; модуль upsell (без него пусто, как
 * core/upsell в v3). Нет функции в базе — сбой «v4 не подключён» (db.ts).
 */
export async function relatedOf(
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
export async function localNames(
  db: V4Db,
  botId: string,
  ids: string[],
  lang: string | null | undefined,
): Promise<Map<string, string>> {
  if (!lang || ids.length === 0) return new Map();
  return localTitles(db, botId, ids, lang);
}

export async function photoUrl(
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

export async function openProduct(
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
  // Кружок (139) есть только в Telegram; тот же товар второй раз подряд его не шлёт.
  const circle =
    input.channel === "telegram" && input.memory.circleShown !== input.productId
      ? await productCircle(db, input.botId, input.productId)
      : null;
  if (circle) input.memory.circleShown = input.productId;
  else if (input.memory.circleShown !== input.productId) delete input.memory.circleShown;
  const related = await relatedOf(
    db,
    input.botId,
    input.productId,
    input.memory.draft.lang,
    input.shop.modules,
  );
  const local = await localNames(db, input.botId, [input.productId], input.memory.draft.lang);
  const stock = await productStock(db, input.botId, input.productId);
  // Набор (122) — модуль bundles: строка «В наборе: …» на языке покупателя.
  const bundle = moduleOn(input.shop.modules, "bundles")
    ? (await productBundle(db, input.botId, input.productId)).items
    : [];
  // Оценки (124) — модуль review_request: «★ Оценка 4,8 из 5 (12)».
  const rating = moduleOn(input.shop.modules, "review_request")
    ? await productRating(db, input.botId, input.productId)
    : null;
  // Ограниченное предложение (132) — модуль limited_offers: отсчёт и остаток.
  const sale = moduleOn(input.shop.modules, "limited_offers")
    ? await offerBadge(db, input.botId, input.productId)
    : null;
  const partNames = bundle.length
    ? await localNames(
        db,
        input.botId,
        bundle.map((b) => b.productId),
        input.memory.draft.lang,
      )
    : new Map<string, string>();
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
      ...(rating ? { rating } : {}),
      ...(sale ? { sale: offerBadgeLine(cardLang(lang), sale) } : {}),
      ...(bundle.length
        ? {
            parts: bundle.map((b) => ({
              title: partNames.get(b.productId) ?? b.title,
              qty: b.qty,
            })),
          }
        : {}),
      ...(photo ? { photoUrl: photo } : {}),
      ...(input.shopBase ? { shopBase: input.shopBase } : {}),
    }),
    circle ? { productId: input.productId, ...circle } : null,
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

/** Короткая реплика — поиск по названию: один товар открывается, несколько — списком. */
/**
 * «Хочу приобрести #кпп»: товар, у которого метка в ключевых словах. Один —
 * карточка товара, несколько — список с номерами. Нет совпадения — null.
 */
export async function byTag(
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
  return show(channel, memory, foundList(memory, items));
}

export async function search(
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

/** Сколько товаров показываем, когда слова нашлись не в названии (разбор 20.2). */
export const WIDE_FOUND_MAX = 5;

/**
 * Поиск без модели шире названия (разбор 20.2): слова покупателя в названии,
 * ключевых словах и описании — та же `find_products`, что у ИИ-продавца.
 * Только активные товары витрины (без вариантов), не больше WIDE_FOUND_MAX.
 * Слов из трёх букв нет — пусто (пустой запрос вернул бы весь каталог).
 */
export async function wideFound(
  db: V4Db,
  botId: string,
  text: string,
): Promise<{ id: string; title: string }[]> {
  if (!/[\p{L}\p{N}]{3,}/u.test(text)) return [];
  const rows = await db.call("find_products", {
    p_bot_id: botId,
    p_query: text,
    p_limit: 20,
  });
  const shown = new Map(
    (await listProducts(db, botId)).filter((p) => p.status === "active").map((p) => [p.id, p]),
  );
  const out: { id: string; title: string }[] = [];
  for (const r of rows) {
    const p = shown.get(String(r.product_id));
    if (!p || out.some((x) => x.id === p.id)) continue;
    out.push({ id: p.id, title: p.title });
    if (out.length === WIDE_FOUND_MAX) break;
  }
  return out;
}

/** Список найденного одной карточкой: номера запоминаем, как у поиска. */
export function foundList(memory: ShopMemory, items: { id: string; title: string }[]) {
  memory.found = items.slice(0, FOUND_MAX).map((it) => it.id);
  memory.listedAt = Date.now();
  delete memory.listHinted;
  return foundCard({ items: items.slice(0, FOUND_MAX), lang: memory.draft.lang ?? "ru" });
}

/** Товары и сумма открытого предложения; закрытое, просроченное или чужое — null. */
export async function offerHead(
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
export async function cart(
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
export async function reorder(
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
 * «Мои заказы» (150, быстрый вопрос Instagram): последние 3 заказа строками с
 * состоянием и кнопка на каждый (карточка своего заказа). Заказов нет — честно и каталог.
 */
export async function myOrders(
  db: V4Db,
  input: Omit<Parameters<typeof openProduct>[1], "productId">,
  memory: ShopMemory,
): Promise<ShopTurnResult> {
  const buyerId = await buyerOf(db, input);
  const rows = await db.call("buyer_recent_orders", {
    p_bot_id: input.botId,
    p_buyer_id: buyerId,
  });
  const raw = rows[0]?.buyer_recent_orders;
  const list = (Array.isArray(raw) ? raw : []) as {
    id: string;
    no: number;
    total_minor: number;
    currency: string;
    state: keyof typeof ORDER_STATE_WORD;
  }[];
  const l = langKey(memory);
  if (list.length === 0) {
    const shown = await catalog(db, input.botId, input.channel, memory);
    const plan = shown.delivery;
    if (plan) plan.card = { ...plan.card, text: `${MY_ORDERS.none[l]}\n\n${plan.card.text}` };
    return shown;
  }
  const lines = list.map(
    (o) =>
      `№${o.no} · ${(Number(o.total_minor) / 100).toFixed(2)} ${o.currency} · ${(ORDER_STATE_WORD[o.state] ?? ORDER_STATE_WORD.unpaid)[l]}`,
  );
  return show(input.channel, memory, {
    screen: "catalog",
    text: `${MY_ORDERS.head[l]}\n${lines.join("\n")}`,
    buttons: [
      ...list.map((o) => ({ label: `№${o.no}`, data: `order:${o.id}` })),
      { label: CATALOG[l], data: "catalog" },
    ],
  });
}

/**
 * «Купить» по цифровому товару, который покупатель только что получил или чей
 * чек уже на проверке: второй заказ не создаётся (Копилка #221/#222). Сказали
 * один раз — повтор молчит. null — можно покупать.
 */
export async function ownedGuard(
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

/**
 * «Корзина (N)» в чате (115): то, что покупатель собрал в Mini App, одним
 * предложением с итогом и «Купить». Предложение помечается в корзине: его
 * оплата корзину очистит, а Mini App до тех пор видит те же товары.
 */
export async function basketTurn(
  db: V4Db,
  input: Omit<Parameters<typeof openProduct>[1], "productId">,
  memory: ShopMemory,
): Promise<ShopTurnResult> {
  const buyerId = await buyerOf(db, input);
  const cart = await readCart(db, input.botId, buyerId);
  const ids = cartProductIds(cart.lines);
  if (ids.length === 0) return catalog(db, input.botId, input.channel, memory);
  const before = memory.offerId;
  const shown = await offerOf(db, input, memory, ids);
  if (memory.offerId && memory.offerId !== before)
    await markCartOffered(db, input.botId, buyerId, cart.rev, memory.offerId);
  return shown;
}

/**
 * Корзина с сайта (154): позиции, которые бот забрал по ссылке ?start=wc_<токен>,
 * одним предложением с итогом и «Купить», как «Корзина (N)».
 */
export async function handoffBasket(
  db: V4Db,
  input: Omit<Parameters<typeof openProduct>[1], "productId">,
  productIds: string[],
): Promise<ShopTurnResult> {
  if (productIds.length === 0) return catalog(db, input.botId, input.channel, input.memory);
  return offerOf(db, input, input.memory, productIds);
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

/** «Пригласить друга» словами: своя ссылка ref_<telegram id> и сколько друзей пришло. */
export async function inviteTurn(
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
