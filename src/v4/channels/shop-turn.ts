/**
 * Путь покупателя без модели: каталог, карточка, оформление нажатиями,
 * заказ один раз, карточка статуса из книги. Свободный текст заказом не
 * становится. Голос и реакция заказ не создают.
 */

import { textTurn } from "./turn/text";
import { parseTicketRate, rateTicket } from "../core/tickets";
import { withHandoffNote, withTicketNo } from "./turn/ticket";
import { quizTurn } from "./quiz-chat";
import { lessonQuizTurn } from "./lesson-quiz-chat";
import { parseRateData, saveReview } from "../core/reviews";
import { openCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { orderMoney, submitReceipt } from "../core/money/money";
import { applyPoints } from "../core/points";
import { orderAllLangs, setAllLangs } from "../core/all-langs";
import { setMarketingOff } from "../core/marketing-off";
import { peekOffer } from "../seller/offers";
import { listProducts } from "../core/platform";
import { deliverPlan, orderActOf, voiceCard } from "./card";
import { PHOTO_TO_SELLER, RECEIPT_REPEAT } from "./words";
import { checkoutView, pressCheckout } from "./checkout-card";
import {
  moduleOn,
  NON_TEXT_WINDOW_MS,
  ShopTurnResult,
  draftStarted,
  BROWSE_TAP,
  ORDER_UUID,
  type ShopTurnInput,
} from "./turn/memory";
import {
  funnelIf,
  inboundOpen,
  spokenLang,
  fromLaunch,
  quiet,
  show,
  buyerOf,
  rememberHuman,
  langKey,
  keepProof,
} from "./turn/common";
import { basketTurn, catalog, myOrders, openProduct, offerHead, ownedGuard } from "./turn/catalog";
import { orderFace, place, payLinkFor } from "./turn/order";
import { lessonsTurn, startPayload, blockedTurn } from "./turn/entry";

export {
  AUTOMATION_MS,
  emptyMemory,
  keepAccepted,
  type PayLinker,
  type SaveProof,
  type SecondStep,
  type ShopMemory,
  type ShopReferral,
  type ShopAgent,
  type ShopTap,
} from "./turn/memory";

export async function shopTurn(db: V4Db, given: ShopTurnInput): Promise<ShopTurnResult> {
  const memory = given.memory;
  let input = await narrowShop(db, given, memory.offerId);
  const quizOn = moduleOn(input.shop.modules, "quiz");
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
    // /start — каталог с верха, а не из раздела, где покупатель был вчера (153).
    delete memory.cat;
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
    return catalog(db, input.botId, input.channel, memory, lang, undefined, quizOn);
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
    return textTurn({
      db,
      input,
      memory,
      text: input.tap.text,
      now: input.now ?? Date.now(),
      press: (data) => shopTurn(db, { ...input, tap: { kind: "button", data } }),
    });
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
  // Раздел каталога (153): cat:<id>, cat:root, cat:rest:<id|root> — «Другие товары».
  if (data.startsWith("cat:")) {
    const rest = /^cat:rest:(root|[0-9a-f-]{36})$/i.exec(data);
    const one = /^cat:(root|[0-9a-f-]{36})$/i.exec(data);
    const id = (rest?.[1] ?? one?.[1] ?? "root").toLowerCase();
    memory.cat = { id: id === "root" ? null : id, ...(rest ? { rest: true as const } : {}) };
    if (memory.cat.id === null && !rest) delete memory.cat;
    memory.page = 0;
    return catalog(db, input.botId, input.channel, memory, undefined, undefined, quizOn);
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
  if (data.startsWith("trate:")) {
    // Оценка закрытого обращения (127): один раз, только своего.
    const rate = parseTicketRate(data);
    const saved = rate
      ? await rateTicket(db, {
          botId: input.botId,
          buyerId: await buyerOf(db, input),
          ticketId: rate.ticketId,
          rating: rate.rating,
        })
      : false;
    const lang = memory.draft.lang ?? (await spokenLang(db, input));
    return catalog(db, input.botId, input.channel, memory, lang, saved ? "rated" : undefined);
  }
  if (data.startsWith("rate:")) {
    // Оценка из просьбы (124): одна на покупателя и товар, только по выданному заказу.
    const rate = parseRateData(data);
    const saved = rate
      ? await saveReview(db, {
          botId: input.botId,
          buyerId: await buyerOf(db, input),
          productId: rate.productId,
          rating: rate.rating,
        })
      : false;
    const lang = memory.draft.lang ?? (await spokenLang(db, input));
    return catalog(db, input.botId, input.channel, memory, lang, saved ? "rated" : "rate_denied");
  }
  if (data.startsWith("renewoff:")) {
    // «Не напоминать» под напоминанием продлить (123): отказ один раз на покупателя и товар.
    const productId = data.slice(9);
    if (ORDER_UUID.test(productId))
      await db.call("renew_stop", {
        p_bot_id: input.botId,
        p_buyer_id: await buyerOf(db, input),
        p_product_id: productId,
      });
    const lang = memory.draft.lang ?? (await spokenLang(db, input));
    return catalog(db, input.botId, input.channel, memory, lang, "renew_off");
  }
  if (data === "unsub" || data === "resub") {
    // «Отписаться» под рекламой (149) и «подписаться» обратно.
    await setMarketingOff(db, input.botId, await buyerOf(db, input), data === "unsub");
    const lang = memory.draft.lang ?? (await spokenLang(db, input));
    return catalog(db, input.botId, input.channel, memory, lang, data);
  }
  if (data === "lessons") return lessonsTurn(db, input, memory, { kind: "list" });
  if (data === "lives") return lessonsTurn(db, input, memory, { kind: "lives" });
  if (data.startsWith("lesson:"))
    return lessonsTurn(db, input, memory, { kind: "open", lessonId: data.slice(7) });
  if (data.startsWith("ldone:"))
    return lessonsTurn(db, input, memory, { kind: "done", lessonId: data.slice(6) });
  // Тест к уроку (156): lq:<урок>, lqa:<вопрос>:<вариант>, lqd:<вопрос>.
  if (/^lq[ad]?:/.test(data)) {
    const r = await lessonQuizTurn(
      db,
      { ...input, memory },
      data,
      input.now ? new Date(input.now) : undefined,
    );
    if (r) return r;
  }
  if (data.startsWith("open:")) {
    return openProduct(db, {
      ...input,
      productId: data.slice(5),
      ...(input.appUrl ? { appUrl: input.appUrl } : {}),
    });
  }
  if (data === "basket") {
    return basketTurn(db, { ...input, ...(input.appUrl ? { appUrl: input.appUrl } : {}) }, memory);
  }
  if (data === "myorders") return myOrders(db, input, memory);
  if (data === "cart" || (data === "back" && memory.orderId)) {
    return catalog(db, input.botId, input.channel, memory);
  }
  // Кнопка «Каталог» под возвратной продажей (125): всегда каталог, начатое оформление не трогаем.
  if (data === "catalog")
    return catalog(db, input.botId, input.channel, memory, undefined, undefined, quizOn);
  // Квиз-подбор (126): без модуля или без квиза — каталог.
  if (data === "quiz" || data.startsWith("qz:")) {
    const r = quizOn ? await quizTurn(db, input, memory, data) : null;
    return r ?? catalog(db, input.botId, input.channel, memory);
  }
  if (data === "back" && !draftStarted(memory.draft)) {
    memory.offerId = memory.orderId ? memory.offerId : null;
    return catalog(db, input.botId, input.channel, memory, undefined, undefined, quizOn);
  }
  const act = orderActOf(data);
  if (act) {
    // Кнопка карточки заказа несёт id заказа (12.8): старая карточка действует на
    // свой заказ. Чужой id не переключает память и ничего не делает.
    if (act.orderId) {
      const buyerId = await buyerOf(db, input);
      const own =
        ORDER_UUID.test(act.orderId) &&
        (
          await db.call("order_for_buyer", {
            p_bot_id: input.botId,
            p_order_id: act.orderId,
            p_buyer_id: buyerId,
          })
        )[0]?.order_for_buyer === true;
      if (!own)
        return memory.orderId
          ? orderFace(db, input.botId, input.channel, memory, input.shop.modules)
          : catalog(db, input.botId, input.channel, memory);
      if (memory.orderId !== act.orderId) {
        memory.orderId = act.orderId;
        memory.askReceipt = false;
        memory.askPromo = false;
      }
    }
    if (!memory.orderId) return catalog(db, input.botId, input.channel, memory);
    const orderId = memory.orderId;
    if (act.act === "cancel") {
      // Отмена только своего открытого заказа без денег и без чека на проверке: решает
      // база под замком строки заказа (v4.cancel_by_buyer). Иначе карточка показывает заказ как есть.
      const money = await orderMoney(db, input.botId, orderId);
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
    if (act.act === "points" && moduleOn(input.shop.modules, "loyalty")) {
      // Сколько списать и можно ли — решает база под замком заказа и покупателя
      // (v4.apply_points): заказ с деньгами, ссылкой или чеком не меняется.
      await applyPoints(db, { botId: input.botId, orderId, by: "buyer" });
      return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
    }
    if (act.act === "langs") {
      // «Все языки» ×N (165): включить или вернуть один язык решает база под
      // замком заказа (v4.set_all_langs): оплаченный или со скидкой не меняется.
      const now = await orderAllLangs(db, input.botId, orderId);
      if (now?.can)
        await setAllLangs(db, { botId: input.botId, orderId, on: !now.on, by: "buyer" });
      return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
    }
    if (act.act === "promo" && moduleOn(input.shop.modules, "coupons")) {
      memory.askPromo = true;
      memory.askReceipt = false;
    }
    if (act.act === "receipt") memory.askReceipt = true;
    if (act.act !== "paynow")
      return orderFace(db, input.botId, input.channel, memory, input.shop.modules);
    return orderFace(
      db,
      input.botId,
      input.channel,
      memory,
      input.shop.modules,
      await payLinkFor(db, input.botId, orderId, input.payLink),
    );
  }
  if (data === "human") {
    const buyerId = await buyerOf(db, input);
    await rememberHuman(db, input.botId, memory);
    const shown = memory.orderId
      ? await orderFace(db, input.botId, input.channel, memory, input.shop.modules)
      : show(input.channel, memory, checkoutView(memory.draft, input.shop).card);
    // Обращение (127): номер покупателю, если модуль helpdesk включён.
    return moduleOn(input.shop.modules, "helpdesk")
      ? withTicketNo(db, input.botId, buyerId, memory, shown)
      : withHandoffNote(db, input.botId, memory, shown);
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
    input = await narrowShop(db, input, memory.offerId);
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

/**
 * Магазин вещей и файлов: заказ одних файлов не спрашивает получение, дату и
 * адрес — как в v3, где шаги доставки только у физического заказа
 * (`priced.kind`). Вещь и файл в одном заказе база не пускает (033/035).
 * Товар не нашёлся среди товаров витрины (вариант) — спрашиваем, как раньше.
 */
async function narrowShop(
  db: V4Db,
  input: ShopTurnInput,
  offerId: string | null | undefined,
): Promise<ShopTurnInput> {
  if (!input.shop.physical || !offerId) return input;
  const peek = await peekOffer(db, {
    botId: input.botId,
    buyerId: await buyerOf(db, input),
    offerId,
  });
  if (!peek.ok || peek.productIds.length === 0) return input;
  const products = await listProducts(db, input.botId);
  // Вещей на витрине нет — «физический» магазин задан настройкой, не товарами: не трогаем.
  if (!products.some((p) => p.physical)) return input;
  const byId = new Map(products.map((p) => [p.id, p.physical]));
  const files = peek.productIds.every((id) => byId.get(id) === false);
  return files ? { ...input, shop: { ...input.shop, physical: false } } : input;
}
