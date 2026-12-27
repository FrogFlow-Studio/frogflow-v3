import { allPriceCountries } from "@/core/pricing/all-prices";
import { isOrderStatusQuestion } from "@/core/consultant/order-status-intent";
import {
  isCancellationConfirmation,
  isCancellationOrderNumberReply,
} from "@/core/consultant/order-cancel-intent";
import { nonceFromMessage } from "@/core/storefront/code-login";
import { explainIncoming } from "../reason";
import { lastPaidOrder, shortLabels } from "@/core/orders/reorder";
import {
  nonTextKind,
  NON_TEXT_WINDOW_MS,
  PHOTO_FORWARDED,
  SELLER_PHOTO,
  TEXT_ONLY,
} from "../nontext";
import { sellerWroteWithin } from "../manager-guard";
import { SELLER_PHONE } from "../phone-notice";
import { noteOrderContact } from "@/core/orders/chat-contact";
import { CHAT_PHONE_REPLY_KEY, serviceNoticeEnabled } from "@/core/notify/service-notices";
import { getSetting } from "@/core/settings/settings";
import { paymentMethodFor } from "@/core/orders/order-model";
import type { TenantContext } from "@/core/tenant/resolve.server";
import {
  setContactPhone,
  noteChatPhone,
  claimStateSection,
  setEmail,
  type Customer,
} from "@/core/customers/customers";
import { getProduct, sortedVariants, type Product } from "@/core/catalog/catalog";
import { addToCart, clearCart, inCart, listCart } from "@/core/cart/cart";
import {
  getOrder,
  listActivePaymentMethods,
  recentAwaitingPaymentOrder,
  type OrderWithItems,
  reorderReport,
} from "@/core/orders/orders";
import { GIFT_MESSAGE_MAX, GIFT_NAME_MAX, normalizeGift } from "@/core/orders/gift";
import {
  activeDeliveryZones,
  checkFulfillmentDate,
  earliestFulfillmentDate,
} from "@/core/fulfillment/fulfillment";
import { closedRules } from "@/core/fulfillment/closed-days";
import { dateAvailability, freeSlotsOnDate } from "@/core/fulfillment/capacity";
import { isoToDisplay, parseDateInput } from "@/core/fulfillment/pure";
import { parseRatingReply } from "@/core/reviews/ask";
import { loadQuiz, quizAnswer } from "@/core/quiz/quiz";
import { hasDeliveredPurchase, saveRating } from "@/core/reviews/reviews";
import { REPLY_WINDOW_MS } from "@/core/chat/reply-window";
import { cartLanguageChoices } from "@/core/cart/languages";
import { escapeHtml, normalizePhone } from "@/channels/telegram/copy";
import { directCopy } from "./copy";
import { notifyAdminsHtml } from "@/channels/telegram/notify";
import { liveTransport, type ZernioTransport } from "../api.server";
import type { NativeOrder, ParsedZernioMessage } from "../message";
import { buyButtonPayload, findOfferVariant, isBuyButtonTitle } from "./buy-button";
import { describeNativeCart, matchNativeItems } from "@/core/whatsapp/native-cart";
import { PLATFORM_LABEL } from "../platform";
import {
  classifyIncoming,
  extractEmail,
  extractProductNumber,
  isCancel,
  isPaymentComplaint,
  isPayTrouble,
  isPaidReport,
  isFromRussia,
  isReceiptHowQuestion,
  isOpenPaymentAction,
  matchDeliveryLangChoice,
  matchLoyaltyPointsChoice,
  matchDirectCommand,
  type DirectCommand,
  matchLocalePick,
  stepAnswer,
  isStepStale,
  matchOrdinal,
  matchZone,
  parseRemoveCommand,
  pickReceiptAttachment,
  plain,
} from "../shop-flow";
import { matchFulfillmentType } from "@/core/fulfillment/pure";
import {
  DEFAULT_DIRECT_BOT,
  isStartPostback,
  isTriggerWord,
  type DirectBotSettings,
} from "@/core/instagram/direct-bot-settings";
import { iceBreakerKind, type IceBreakerKind } from "@/core/instagram/ice-breakers";
import {
  BTN,
  SELLER_ACTIVE_MS,
  type Shop,
  type ShopOutcome,
  hint,
  inDialog,
  localeOf,
  mayHint,
  LIST_TTL_MS,
  memory,
  remember,
  reply,
  setMode,
  stepAnswerFits,
  strict,
} from "./context.server";
import {
  pickByNumber,
  pickByTag,
  pickSectionByName,
  pickSeveral,
  sendProductCard,
  showCatalog,
} from "./catalog.server";
import { addAndShowCart, cartCard, removeFromCart, showCart } from "./cart.server";
import {
  afterDate,
  afterGiftChoice,
  askCountry,
  askFulfillmentDate,
  askGift,
  askGiftMessage,
  askGiftWrap,
  askLocale,
  askNote,
  askPoints,
  askQuizQuestion,
  askZoneOrAddress,
  choosePayment,
  continueCheckout,
  finishAfterGift,
  finishAfterNote,
  finishCheckout,
  finishQuiz,
  pickZone,
  proceedToFulfillmentOrPlace,
  proceedToLanguageOrPlace,
  resumeExpressOrder,
  alreadyBoughtExpress,
  resumePendingPayChoice,
  saveOrderEmail,
  startCheckout,
  startQuiz,
} from "./checkout.server";
import { receiveProof, showOrders, showPoints } from "./receipt.server";
import { blockedByProofLock, loadProofLock, replyLocked } from "./proof-lock.server";
import { cancelFreshOrder, emailOptional, filesHereOnce, textReceipt } from "./evening.server";
import { looksLikeEmailAttempt, wantsFilesHere } from "@/core/orders/email-ask";
import { countryAnswer, countryFromChat } from "./country.server";
import { triageQuestion } from "./triage.server";
import {
  cantSendReceipt,
  confirmOldResend,
  kaspiForeignTrouble,
  dropPaidStep,
  numberWhileUnpaid,
  payFailedCaption,
  payFailedText,
} from "./pay-trouble.server";

export async function handleShopMessage(
  ctx: TenantContext,
  customer: Customer,
  msg: ParsedZernioMessage,
  transport: ZernioTransport = liveTransport,
  bot: DirectBotSettings = DEFAULT_DIRECT_BOT,
): Promise<{ outcome: ShopOutcome; customer: Customer }> {
  const locale = localeOf(ctx, customer);
  const s: Shop = {
    ctx,
    customer,
    transport,
    conversationId: msg.conversationId!,
    accountId: msg.accountId!,
    platform: msg.platform,
    locale,
    m: directCopy(ctx.tenant, msg.platform, locale),
    bot,
    inboundAt:
      msg.sentAt && Number.isFinite(Date.parse(msg.sentAt)) ? Date.parse(msg.sentAt) : null,
  };
  // Чек на проверке при включённой настройке: каталог и корзина закрыты (shop/proof-lock).
  s.lock = await loadProofLock(s);
  const outcome = await route(s, msg);
  return { outcome, customer: s.customer };
}

/** true — реплика была оценкой и обработана; false — шаг снят, разбираем реплику как обычно. */
async function handleRatingAnswer(s: Shop, text: string): Promise<boolean> {
  const {
    review_product_id: productId,
    review_ask_at: askedAt,
    review_order_id: orderId,
    ...rest
  } = s.customer.state;
  const fresh = Date.now() - Date.parse(askedAt ?? "") < REPLY_WINDOW_MS;
  const rating = parseRatingReply(text);
  await setMode(s, {
    ...rest,
    mode: "idle",
    review_product_id: undefined,
    review_ask_at: undefined,
    review_order_id: undefined,
  });
  if (!fresh || rating == null || !productId || !s.ctx.tenant.modules.review_request) return false;
  const telegramId = s.customer.telegramId;
  if (!(await hasDeliveredPurchase(s.ctx, telegramId, productId))) {
    await reply(s, s.m.reviewNotAllowed, { force: true });
    return true;
  }
  await saveRating(s.ctx, telegramId, productId, rating);
  // В заказе есть ещё не оценённый товар — спрашиваем следующий тем же шагом. Это ответ в
  // открытом окне на цифру покупателя, а не новая маркетинговая отправка.
  const next = orderId
    ? (await (await import("@/core/reviews/ask")).unratedProducts(s.ctx, orderId, telegramId))[0]
    : undefined;
  if (!next) {
    await reply(s, s.m.ratingThanks, { force: true });
    return true;
  }
  await setMode(s, {
    ...rest,
    mode: "awaiting_rating",
    review_product_id: next.id,
    review_order_id: orderId,
    review_ask_at: new Date().toISOString(),
  });
  await reply(s, `${s.m.ratingThanks}\n\n${s.m.reviewAskDirect(next.name)}`, { force: true });
  return true;
}

/** Код входа на витрину (В5): метку и код сверяет core/storefront/code-login. */
async function handleLoginCode(s: Shop, nonce: string): Promise<ShopOutcome> {
  const { env } = await import("@/config/env");
  const { codeLoginOpen } = await import("@/core/storefront/code-login-gate");
  if (!(await codeLoginOpen(s.ctx))) {
    await reply(s, plain(s.m.loginCodeBad), { force: true });
    return "handled";
  }
  const { issueLoginCode } = await import("@/core/storefront/code-login");
  const r = await issueLoginCode(s.ctx, env().SESSION_SECRET, s.customer, nonce);
  // Дальше диалог пишет состояние целиком (remember): берём свежее, иначе запись входа затрётся.
  if (r.ok) s.customer = r.customer;
  const text = r.ok
    ? s.m.loginCodeMsg(r.code, r.ttlMin)
    : r.reason === "wait"
      ? s.m.loginCodeWait
      : s.m.loginCodeBad;
  await reply(s, plain(text), { force: true });
  return "handled";
}

/** «Не проходит российская карта»: оплата уже не удалась — ссылку не повторяем. */
/** «А ссылка где?», «пришлите ссылку», «where is the link». */
const LINK_QUESTION = /ссылк|сілтеме|havola|\blink\b/i;
const KASPI_PAYMENT_INTENT =
  /(?:оплат|pay|төле|to['’]?lash)[^\n]{0,24}kaspi|kaspi[^\n]{0,24}(?:оплат|pay|төле|to['’]?lash)/iu;
const PAY_FAILED = /не\s*(смог|могу|получ|проход|прош|выход|принима)|ошибк|отклон|отказ/i;

async function route(s: Shop, msg: ParsedZernioMessage): Promise<ShopOutcome> {
  const text = msg.text;
  let mode = s.customer.state.mode;
  s.why = explainIncoming({
    mode,
    text,
    postback: msg.postbackPayload,
    trigger: Boolean(text) && isTriggerWord(text, s.bot.triggers),
    attachments: msg.attachments.length,
  });

  // Корзина из каталога Meta — штатная корзина WhatsApp мимо бота.
  if (msg.nativeOrder) {
    if (await blockedByProofLock(s, "cart")) return "handled";
    return handleNativeCart(s, msg.nativeOrder);
  }

  // Строка списка WhatsApp «STEP:<n>» — ответ на текущий шаг, как набранная цифра.
  const step = stepAnswer(msg.postbackPayload);
  if (step) return route(s, { ...msg, postbackPayload: null, text: step });
  // Кнопка «Купить» автоматизации с payload «/start» или словом-вызовом —
  // открыть магазин, как набранное слово-вызов (раньше уходила продавцу вопросом).
  if (isStartPostback(msg.postbackPayload, s.bot.triggers)) return openShop(s);
  const ib = iceBreakerKind(msg.postbackPayload);
  if (ib) return handleIceBreaker(s, ib);
  if (msg.postbackPayload) return handlePostback(s, msg.postbackPayload);
  // «🛒 Купить» консультанта пришло без нашего payload («0» у WhatsApp):
  // товар — из последней кнопки, которую консультант поставил этому покупателю.
  const opaqueBuy = opaqueBuyTap(s, msg);
  if (opaqueBuy) return handlePostback(s, opaqueBuy);

  // Заказ шага оплаты уже оплачен — шаг снят, реплику разбирает ИИ после
  // оплаты, а не шаг оплаты (Копилка 12.10, _marina_lyalina_ #149).
  if (await dropPaidStep(s)) mode = s.customer.state.mode;

  // Число в ответ на «какой номер отменить?» или «да» на «Отменить заказ №…?» —
  // продолжение хода AI, не выбор checkout, даже если у покупателя активен шаг оплаты.
  const cancelRecent = s.customer.state.consultant?.recent ?? [];
  if (
    text &&
    (isCancellationOrderNumberReply(cancelRecent, text) ||
      isCancellationConfirmation(cancelRecent, text))
  ) {
    const consultant = await import("@/core/consultant/engine.server");
    if (await consultant.consultantEnabled(s.ctx)) {
      if (consultant.isPaused(s.customer)) {
        s.customer = await consultant.resumeConsultant(s.ctx, s.customer);
      }
      return "question";
    }
  }

  // Проверку существующего заказа должен выполнить AI-консультант с read-only tool,
  // а не общий shop triage или обработчик шага оплаты.
  if (text && isOrderStatusQuestion(text)) return "question";

  // Старая кнопка оплаты не должна выглядеть как новый вопрос консультанту.
  // Если state сбросился, восстанавливаем только существующий неоплаченный
  // заказ; без него не создаём заказ и не просим прислать чек.
  if (
    text &&
    (!mode || mode === "idle") &&
    (KASPI_PAYMENT_INTENT.test(text) || isOpenPaymentAction(text))
  ) {
    const stateOrderId = Number(s.customer.state.pending_order_id);
    const recentOrderId = await recentAwaitingPaymentOrder(s.ctx, s.customer);
    const orderIds = [...new Set([stateOrderId, recentOrderId])].filter(
      (id): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0,
    );
    let activeOrder: OrderWithItems | null = null;
    for (const id of orderIds) {
      const candidate = await getOrder(s.ctx, id);
      if (
        candidate?.telegram_id === s.customer.telegramId &&
        candidate.status === "awaiting_payment"
      ) {
        activeOrder = candidate;
        break;
      }
    }
    if (activeOrder) {
      await setMode(s, { mode: "choose_pay", pending_order_id: activeOrder.id });
      if (await resumePendingPayChoice(s)) return "handled";
    }
    await reply(s, s.m.paymentNoActiveOrder, { force: true });
    return "handled";
  }

  // Вложение без ссылки (Zernio сменил форму события): если ждём чек — просим
  // прислать ещё раз, а не отвечаем как на вопрос и не теряем его молча.
  if (msg.mediaWithoutUrl && msg.attachments.length === 0 && !text) {
    const waiting =
      ((mode === "awaiting_proof" || mode === "awaiting_payment") &&
        s.customer.state.pending_order_id) ||
      (await recentAwaitingPaymentOrder(s.ctx, s.customer));
    if (waiting) {
      console.warn(`[zernio:${s.ctx.tenant.id}] вложение без ссылки на шаге оплаты`);
      await reply(s, s.m.proofFailed, { force: true });
      return "handled";
    }
  }

  // Вложение: чек на шаге оплаты или по свежему открытому заказу.
  if (msg.attachments.length > 0) {
    const url = pickReceiptAttachment(msg.attachments);
    let orderId =
      (mode === "awaiting_proof" || mode === "awaiting_payment") &&
      s.customer.state.pending_order_id
        ? Number(s.customer.state.pending_order_id)
        : null;
    if (!orderId) orderId = await recentAwaitingPaymentOrder(s.ctx, s.customer);
    if (orderId && url) {
      const index = msg.attachments.find((a) => a.url === url)?.index;
      const again =
        msg.platformMessageId && index != null
          ? { platformMessageId: msg.platformMessageId, index }
          : null;
      // Фото с подписью «не проходит» — скриншот ошибки, а не чек (AATeach 12.10, #1435).
      if (text && (await payFailedCaption(s, orderId, text))) return "question";
      await receiveProof(s, url, orderId, again);
      return "handled";
    }
    // Скриншот с адресом на вопрос о почте: один раз просим написать текстом и
    // ждём адрес дальше, а не молчим (AATeach 11.10, kalieva6631 #1417).
    if (
      !text &&
      (mode === "awaiting_email" || mode === "awaiting_order_email") &&
      nonTextKind(msg.attachments) === "photo"
    ) {
      if (await claimNonTextReply(s)) await reply(s, s.m.emailTextOnly, { force: true });
      return "handled";
    }
    // Не чек (голосовое, видео, стикер) на шаге оплаты — продавцу, а не «пришлите
    // чек»: это чаще вопрос (AATeach 11.10).
    if (orderId && !text) return "question";
    return text ? route(s, { ...msg, attachments: [] }) : handleNonText(s, msg);
  }

  if (!text) return "question";

  // «вход <метка>» с сайта (В5): код для входа на витрину присылаем в этот же чат.
  const loginNonce = nonceFromMessage(text);
  if (loginNonce) return handleLoginCode(s, loginNonce);

  // Текст чека из Kaspi («Оплата совершена 800 ₸ … № чека QR…»): скриншот
  // приложение не даёт — чек принимается текстом (AATeach 11.10, #1391).
  if (await textReceipt(s, mode, text)) return "handled";

  // «Да» на «прислать ещё раз заказ №N от …?» (заказ старше 14 дней, AATeach 12.10).
  const resent = await confirmOldResend(s, text);
  if (resent) return resent;

  // «Не проходит» сразу после фото: чек снимается, заказ снова ждёт оплату.
  // Что платёж не прошёл, решает модель (AATeach 12.10, kopats23 #1435).
  if (await payFailedText(s, text)) return "question";

  // Просьба об оценке (core/reviews/ask): цифра 1–5 в окне ответа — оценка, любой
  // другой текст — обычная переписка, шаг снимается. Раньше шага «устарел»: просьба
  // уходит кроном и «последнюю реплику бота» не обновляет.
  if (mode === "awaiting_rating") {
    const answered = await handleRatingAnswer(s, text);
    if (answered) return "handled";
    mode = s.customer.state.mode;
  }

  // Шаг, заданный давно, реплику не забирает: это уже переписка с продавцом.
  // Язык сам не спрашивается (только словом «язык»): покупатели путались, а
  // бот просыпался на ответ продавцу (Educational Bot, 29.09).
  if (isStepStale(mode, memory(s.customer).last_reply_at)) {
    await setMode(s, { mode: "idle", placing_order: undefined, locale_misses: undefined });
    mode = "idle";
  }

  // «/start» — и слово отмены, и вызов магазина. Вне сценария и вне разговора с
  // ботом это вызов: иначе в строгом режиме (он по умолчанию) первое «/start»
  // покупателя молча уходило продавцу обращением (Копилка русоведа, 04.10).
  const idleNow = !mode || mode === "idle";
  const startCall = idleNow && !inDialog(s) && text.trim().toLowerCase() === "/start";
  if (isCancel(text) && !startCall) {
    if (idleNow && !inDialog(s) && !s.customer.state.pending_order_id) return "question";
    // В магазине с ИИ именно консультант выбирает действие и вызывает инструмент
    // отмены; код остаётся только безопасным исполнителем. Без ИИ — старый fallback.
    const consultant = await import("@/core/consultant/engine.server");
    if (await consultant.consultantEnabled(s.ctx)) {
      if (consultant.isPaused(s.customer)) {
        s.customer = await consultant.resumeConsultant(s.ctx, s.customer);
      }
      return "question";
    }
    // Сразу после оформления «отмена» — про заказ, а не про шаг (AATeach 11.10, #1396).
    if (await cancelFreshOrder(s)) return "handled";
    // Если заказ есть, но его нельзя отменить автоматом (уже оплачен/не найден/неожиданный статус),
    // не сбрасываем контекст и не обещаем отмену: пусть запрос проверит менеджер.
    if (s.customer.state.pending_order_id) {
      if (consultant.isPaused(s.customer)) {
        s.customer = await consultant.resumeConsultant(s.ctx, s.customer);
      }
      return "question";
    }
    await setMode(s, { mode: "idle" });
    if (consultant.isPaused(s.customer)) {
      s.customer = await consultant.resumeConsultant(s.ctx, s.customer);
    }
    await reply(s, `${plain(s.m.useMenu)}\n\n${hint(s)}`, {
      force: true,
      buttons: [BTN.catalog(s.m), BTN.cart(s.m)],
    });
    return "handled";
  }

  // Слова-вызовы продавца открывают магазин, как встроенная команда «каталог».
  const command = isTriggerWord(text, s.bot.triggers) ? "catalog" : matchDirectCommand(text);
  if (command) {
    if (!featureAllows(s, command)) return "question";
    // Строгий режим: «оплата», «страна», «язык» — частые слова в переписке с
    // продавцом; без живого разговора с ботом они его не будят.
    if (
      !["catalog", "cart", "orders", "points", "quiz", "reorder"].includes(command) &&
      !inDialog(s)
    )
      return "question";
    if (await blockedByProofLock(s, command)) return "handled";
    if (mode && mode !== "idle" && mode !== "awaiting_proof") await setMode(s, { mode: "idle" });
    switch (command) {
      case "catalog":
        return openShop(s);
      case "cart":
        await showCart(s, true);
        return "handled";
      case "checkout":
        await startCheckout(s);
        return "handled";
      case "orders":
        await showOrders(s);
        return "handled";
      case "points":
        await showPoints(s);
        return "handled";
      case "language":
        await askLocale(s);
        return "handled";
      case "quiz":
        await startQuiz(s);
        return "handled";
      case "reorder":
        return reorderLast(s);
      case "country":
        await askCountry(s, false);
        return "handled";
    }
  }

  // Выбор языка не держит переписку: не язык в ответ — шаг снимается, реплика
  // разбирается как обычная (вопрос — продавцу). Повтор «Выберите язык» на
  // вопрос о работе встречал клиента в WhatsApp (скрин Якова, BOVI 29.09).
  if (mode === "awaiting_locale" && matchLocalePick(text) === null) {
    await setMode(s, { mode: "idle", locale_misses: undefined });
    mode = "idle";
  }

  // Вопрос о почте после оплаты тоже не держит: не адрес и без «@» («А на ватсап
  // можно?», код товара «212») — шаг снимается, реплика разбирается как обычная.
  // «Это не похоже на почту» трижды не давало купить ещё (AATeach 11.10, #1380).
  if (mode === "awaiting_order_email" && !extractEmail(text) && !text.includes("@")) {
    // «anna mail.ru» — опечатка в адресе, а не отказ: подсказка с примером.
    if (looksLikeEmailAttempt(text)) {
      await reply(s, s.m.emailHint, { force: true });
      return "handled";
    }
    await setMode(s, { mode: "idle" });
    mode = "idle";
    // «Вацап отправте», «а в инстаграм можно?» — почта по желанию: файлы придут
    // сюда, почту больше не спрашиваем (AATeach 11.10, kalieva6631 #1417).
    if (wantsFilesHere(text) && (await emailOptional(s)))
      return (await filesHereOnce(s)) ? "handled" : "question";
  }

  // Строгий режим: на вопрос бота — только похожий ответ; иначе одна подсказка
  // сразу после вопроса, а дальше реплика остаётся продавцу.
  const paymentStep =
    mode === "awaiting_proof" || mode === "choose_pay" || mode === "awaiting_payment";
  // Страна словами («Я из России», «Махачкала») — понимает модель, а не только
  // номер из списка: иначе список приходил второй раз (AATeach, ночь 11.10).
  const countryPick = mode === "awaiting_country" ? await countryAnswer(s, text) : null;
  if (
    strict(s) &&
    mode &&
    mode !== "idle" &&
    !paymentStep &&
    !(mode === "awaiting_country" ? countryPick : await stepAnswerFits(s, mode, text))
  ) {
    if (!mayHint(s)) return "question";
    // Почта необязательна: сразу после вопроса не адрес — к оплате без почты.
    if (mode === "awaiting_email" && !text.includes("@")) {
      await skipEmail(s);
      return "handled";
    }
    s.hint = true;
  }

  // Шаги сценария — текстом.
  switch (mode) {
    case "awaiting_locale": {
      // Не язык сюда не доходит: шаг снят выше.
      const picked = matchLocalePick(text)!;
      await remember(
        s,
        { locale_picked_at: new Date().toISOString() },
        { mode: "idle", locale: picked, locale_misses: undefined },
      );
      s.locale = picked;
      s.m = directCopy(s.ctx.tenant, s.platform, picked);
      await reply(s, s.m.languageSaved, { force: true });
      await showCatalog(s, null, 0, true);
      return "handled";
    }
    case "awaiting_quiz": {
      const quiz = await loadQuiz(s.ctx);
      const q = Number(s.customer.state.quiz_q) || 0;
      const pick = matchOrdinal(text, quiz.questions[q]?.options.length ?? 0);
      const tags = Array.isArray(s.customer.state.quiz_tags)
        ? (s.customer.state.quiz_tags as string[])
        : [];
      const step = pick === null ? null : quizAnswer(quiz, tags, q, pick);
      // Не номер варианта: повторяем вопрос; вопроса уже нет (продавец поправил квиз) — сначала.
      if (!step) {
        await (quiz.questions[q] ? askQuizQuestion(s, quiz, q) : startQuiz(s));
        return "handled";
      }
      if (step.done) await finishQuiz(s, step.tags);
      else {
        await setMode(s, { quiz_tags: step.tags, quiz_q: step.next });
        await askQuizQuestion(s, quiz, step.next);
      }
      return "handled";
    }
    case "awaiting_country": {
      const picked = countryPick;
      if (!picked)
        return askCountry(s, s.customer.state.placing_order === true).then(
          () => "handled" as const,
        );
      const forCheckout = s.customer.state.placing_order === true;
      // Шаг оплаты при ценах во всех валютах (core/pricing/all-prices): остальное
      // оформление уже пройдено — сразу к заказу.
      const payStep = forCheckout && s.customer.state.pay_choice_pending === true;
      await setMode(s, {
        mode: "idle",
        country_code: picked.code,
        country_name: picked.name,
        placing_order: undefined,
        pay_choice_pending: undefined,
      });
      await reply(s, s.m.countrySaved(picked.name), { force: true });
      if (payStep) await finishCheckout(s, picked.code);
      else if (forCheckout) await proceedToFulfillmentOrPlace(s, picked.code);
      else await continueAfterCountry(s);
      return "handled";
    }
    case "awaiting_contact": {
      const phone = normalizePhone(text);
      if (!phone) return reply(s, s.m.phoneInvalid).then(() => "handled" as const);
      s.customer = await setContactPhone(s.ctx, s.customer, phone);
      await setMode(s, { mode: "idle" });
      await reply(s, s.m.contactSaved, { force: true });
      await continueCheckout(s);
      return "handled";
    }
    case "awaiting_variant_choice": {
      const mem = memory(s.customer);
      const pid = mem.variant_product;
      const ids = mem.list?.kind === "variants" ? mem.list.ids : [];
      let matchedVariantId: string | null = null;
      const idx = matchOrdinal(text, ids.length);
      if (idx !== null && ids[idx]) {
        matchedVariantId = ids[idx]!;
      }
      if (!matchedVariantId && pid) {
        const p = await getProduct(s.ctx, pid);
        if (p && p.product_variants?.length) {
          const norm = text.toLowerCase().trim();
          const num = norm.match(/\b\d{1,3}\b/)?.[0];
          const found = p.product_variants.find((v) => {
            const vn = v.name.toLowerCase().trim();
            if (vn === norm || vn.includes(norm) || norm.includes(vn)) return true;
            if (num) {
              const vNum = vn.match(/\b\d{1,3}\b/)?.[0];
              if (vNum === num) return true;
            }
            return false;
          });
          if (found) matchedVariantId = found.id;
        }
      }
      if (pid && matchedVariantId) {
        await setMode(s, { mode: "idle" });
        await addAndShowCart(s, pid, matchedVariantId);
        return "handled";
      }
      if (pid) {
        const p = await getProduct(s.ctx, pid);
        if (p) return sendProductCard(s, p, true).then(() => "handled" as const);
      }
      await setMode(s, { mode: "idle" });
      break;
    }
    case "awaiting_delivery_lang": {
      const langs = await cartLanguageChoices(s.ctx, s.customer);
      const choice = matchDeliveryLangChoice(text, langs);
      const cc = s.customer.state.country_code;
      if (!choice || !cc)
        return proceedToLanguageOrPlace(s, cc ?? "").then(() => "handled" as const);
      await setMode(s, { mode: "idle", delivery_lang: choice });
      await finishCheckout(s, cc);
      return "handled";
    }
    case "awaiting_points_choice": {
      const choice = matchLoyaltyPointsChoice(text);
      const cc = s.customer.state.country_code;
      if (!choice || !cc) return askPoints(s).then(() => "handled" as const);
      await setMode(s, { mode: "idle", use_points: choice === "yes" });
      await finishCheckout(s, cc);
      return "handled";
    }
    case "awaiting_gift_choice": {
      const choice = matchLoyaltyPointsChoice(text);
      const cc = s.customer.state.country_code;
      if (!cc) return askGift(s).then(() => "handled" as const);
      // Непонятный ответ: переспросить один раз, потом считать «нет» и оформлять дальше.
      if (!choice && !s.customer.state.gift_reask) {
        await setMode(s, { gift_reask: true });
        return askGift(s).then(() => "handled" as const);
      }
      return afterGiftChoice(s, cc, choice === "yes").then(() => "handled" as const);
    }
    case "awaiting_gift_wrap": {
      const choice = matchLoyaltyPointsChoice(text);
      const cc = s.customer.state.country_code;
      if (!cc) return askGiftWrap(s).then(() => "handled" as const);
      if (!choice && !s.customer.state.gift_reask) {
        await setMode(s, { gift_reask: true });
        return askGiftWrap(s).then(() => "handled" as const);
      }
      await setMode(s, { mode: "idle", gift_wrap: choice === "yes", gift_reask: undefined });
      await finishCheckout(s, cc);
      return "handled";
    }
    case "awaiting_gift_recipient": {
      const g = normalizeGift({ recipient: text });
      await setMode(s, {
        mode: "awaiting_gift_message",
        gift_on: true,
        gift_recipient: g.recipient,
      });
      if (g.truncated) await reply(s, s.m.giftTruncatedNote(GIFT_NAME_MAX), { force: true });
      await askGiftMessage(s);
      return "handled";
    }
    case "awaiting_gift_message": {
      const g = normalizeGift({ message: text });
      if (g.truncated) await reply(s, s.m.giftTruncatedNote(GIFT_MESSAGE_MAX), { force: true });
      await finishAfterGift(s, g.message);
      return "handled";
    }
    case "awaiting_fulfillment_type": {
      const type = matchFulfillmentType(text);
      if (!type) return reply(s, s.m.fulfillmentTypePrompt).then(() => "handled" as const);
      await setMode(s, { checkout_fulfillment_type: type });
      await askFulfillmentDate(s);
      return "handled";
    }
    case "awaiting_fulfillment_date": {
      const iso = parseDateInput(text);
      const rules = await closedRules(s.ctx);
      // Минимум — на сегодня, а не на момент вопроса (сохранённая дата — только для текста).
      const minIso = await earliestFulfillmentDate(s.ctx, s.customer, rules);
      if (!iso) return reply(s, s.m.fulfillmentDateInvalid).then(() => "handled" as const);
      const check = checkFulfillmentDate(iso, minIso, rules);
      if (!check.ok)
        return reply(
          s,
          check.reason === "early"
            ? s.m.fulfillmentDateTooEarly(isoToDisplay(check.minDate))
            : s.m.fulfillmentDateClosed(isoToDisplay(check.nextDate)),
        ).then(() => "handled" as const);
      const avail = await dateAvailability(s.ctx, iso, rules);
      if (!avail.ok)
        return reply(
          s,
          s.m.fulfillmentDateFull(avail.nextDate ? isoToDisplay(avail.nextDate) : null),
        ).then(() => "handled" as const);
      await setMode(s, { checkout_fulfillment_at: iso });
      await afterDate(s);
      return "handled";
    }
    case "awaiting_fulfillment_slot": {
      const { fulfillmentSlots, normalizeSlot, withSlot } =
        await import("@/core/fulfillment/slots");
      const date = s.customer.state.checkout_fulfillment_at;
      // Номер в списке — среди свободных слотов, как их видел покупатель (afterDate).
      const slots = date ? await freeSlotsOnDate(s.ctx, date) : await fulfillmentSlots(s.ctx);
      const all = await fulfillmentSlots(s.ctx);
      const n = /^\s*(\d{1,2})\s*$/.exec(text)?.[1];
      const named = n ? undefined : all.find((x) => x === normalizeSlot(text));
      if (named && !slots.includes(named)) await reply(s, s.m.fulfillmentSlotFull);
      const slot = n ? slots[Number(n) - 1] : slots.find((x) => x === named);
      if (!slot || !date) {
        await setMode(s, { checkout_fulfillment_at: date?.slice(0, 10) });
        await afterDate(s);
        return "handled";
      }
      await setMode(s, { checkout_fulfillment_at: withSlot(date, slot) });
      await afterDate(s);
      return "handled";
    }
    case "awaiting_delivery_zone": {
      const zones = await activeDeliveryZones(s.ctx);
      const z = matchZone(text, zones);
      if (!z) return askZoneOrAddress(s).then(() => "handled" as const);
      await pickZone(s, z.id);
      return "handled";
    }
    case "awaiting_address": {
      await setMode(s, { checkout_fulfillment_address: text.slice(0, 500) });
      await askNote(s);
      return "handled";
    }
    case "awaiting_fulfillment_note": {
      await finishAfterNote(s, text.slice(0, 500));
      return "handled";
    }
    case "awaiting_kaspi_phone":
    case "awaiting_kaspi_bin": {
      const { kaspiInvoiceText } = await import("./kaspi-invoice.server");
      return kaspiInvoiceText(s, text);
    }
    case "awaiting_email": {
      const email = extractEmail(text);
      // Почта необязательна. Не адрес («Можете на почту», «Оплата на каспи?») —
      // идём к оплате без почты, а не держим покупателя на шаге (Копилка 09.10).
      // С «@» — похоже на опечатку в адресе: просим ещё раз.
      if (!email && !text.includes("@")) return skipEmail(s).then(() => "handled" as const);
      if (!email) return reply(s, s.m.emailHint, { force: true }).then(() => "handled" as const);
      try {
        s.customer = await setEmail(s.ctx, s.customer, email);
      } catch (e) {
        // Шаг остаётся «жду почту»: покупатель пришлёт её ещё раз.
        console.error(`[zernio:${s.ctx.tenant.id}] почта покупателя: ${String(e)}`);
        await reply(s, s.m.emailSaveFailed, { force: true });
        return "handled";
      }
      await setMode(s, { mode: "idle" });
      // Шаг остался с давнего оформления, а корзины уже нет: адрес — о прошлом
      // заказе, а не к оформлению («🛒 Корзина пуста.» lady_brown_hair_pp,
      // AATeach 12.10). Разбирает ИИ после оплаты; не о заказе — продавцу.
      if ((await listCart(s.ctx, s.customer)).length === 0) {
        const { postPayAssist } = await import("./postpay.server");
        return (await postPayAssist(s, text)) ?? "question";
      }
      const cc = s.customer.state.country_code;
      if (!cc) return askCountry(s, true).then(() => "handled" as const);
      await finishCheckout(s, cc);
      return "handled";
    }
    case "awaiting_order_email": {
      const email = extractEmail(text);
      if (!email) return reply(s, s.m.emailHint, { force: true }).then(() => "handled" as const);
      await saveOrderEmail(s, Number(s.customer.state.pending_order_id), email);
      return "handled";
    }
    case "awaiting_proof":
    case "choose_pay":
    case "awaiting_payment": {
      if (isPaymentComplaint(text)) return "question";
      // «Скриншот не загружается», «можно чек на ватсап?» — чек можно текстом,
      // а не второй раз про скрепку (AATeach 12.10, asya_6465, galinka.iva).
      const offered = await cantSendReceipt(s, text);
      if (offered) return offered;
      // URL-кнопка оплаты в WhatsApp может вернуться текстом. Это действие по
      // текущему заказу, а не новый запрос подобрать товар.
      if (
        mode === "awaiting_proof" &&
        (KASPI_PAYMENT_INTENT.test(text) || isOpenPaymentAction(text))
      ) {
        await reply(s, s.m.afterProofManual, { force: true });
        return "handled";
      }
      // «Не знаю как», «как отправить чек»: объяснить, как приложить скриншот,
      // а не молчать (строгий режим) и не повторять «пришлите чек» (#72, 10.10).
      if (mode === "awaiting_proof" && isReceiptHowQuestion(text)) {
        await reply(s, s.m.receiptHowTo, { force: true });
        return "handled";
      }
      const opaquePaymentTapText = text
        .trim()
        .replace(/^[^\p{L}\p{N}]+/u, "")
        .replace(/[.!?]+$/u, "");
      if (
        mode === "awaiting_payment" &&
        s.customer.state.pending_order_id &&
        msg.metadata.zernioOpaqueButtonTap === true &&
        (isOpenPaymentAction(text) ||
          /^(?:оплата\s+картой|оплатить\s+картой|pay\s+by\s+card)$/iu.test(opaquePaymentTapText))
      ) {
        // URL уже показан в предыдущем сообщении; не повторяем ссылку или подсказку.
        return "handled";
      }
      // «А ссылка где?» после кнопки оплаты: та же ссылка текстом, а не «пришлите
      // чек» (заказ #98 Копилки, 10.10). Ссылку Kaspi не повторяем: это новый счёт.
      const link = s.customer.state.pay_link;
      if (
        mode === "awaiting_payment" &&
        link == null &&
        (KASPI_PAYMENT_INTENT.test(text) || isOpenPaymentAction(text))
      ) {
        await reply(s, s.m.payLinkAboveHint, { force: true });
        return "handled";
      }
      if (
        mode === "awaiting_payment" &&
        (LINK_QUESTION.test(text) ||
          isOpenPaymentAction(text) ||
          /оплат\w*\s*карт|карт\w*\s*(онлайн|рф)|картамен|pay\s*by\s*card/i.test(text) ||
          (link === "rk" && KASPI_PAYMENT_INTENT.test(text))) &&
        (link === "pdm" || link === "rk") &&
        (await choosePayment(s, link, { asText: true })) !== undefined
      )
        return "handled";
      // «Не смогла оплатить», «я из России, можно по номеру»: не «пришлите
      // чек» (заказ #46 Копилки, 09.10) — реквизиты для России, если они
      // заведены, иначе честно: вопрос у продавца, он напишет здесь.
      if (isPayTrouble(text)) {
        const ru = isFromRussia(text)
          ? await paymentMethodFor(s.ctx, "RU").catch(() => null)
          : null;
        if (ru?.instructions && ru.country_code !== s.customer.state.country_code) {
          s.handoff = true;
          await reply(s, `${ru.instructions}\n\n${plain(s.m.afterProofManual)}`, { force: true });
          return "question";
        }
        // Реквизитов РФ нет, а Продамус есть: его форма принимает карты РФ —
        // сразу ссылка, а не «передал продавцу» (Копилка, заказ #73, 10.10).
        // Не прошла карта — это к продавцу, ссылку не повторяем.
        if (
          isFromRussia(text) &&
          !PAY_FAILED.test(text) &&
          (await choosePayment(s, "pdm", { ruCard: true }))
        )
          return "handled";
        // Покупатель из Кыргызстана, Узбекистана… на переводе Kaspi: Kaspi берёт
        // только карты Казахстана — так и сказать (Копилка 12.10, kramiliia #159).
        if (!isFromRussia(text) && (await kaspiForeignTrouble(s, text))) return "question";
        s.handoff = true;
        await reply(s, s.m.payTroubleHandoff, { force: true });
        // Не прошла оплата «Картой РФ»: форма берёт только карты российских
        // банков, а у покупателя чаще карта Казахстана — ещё раз выбор оплаты
        // с Kaspi, а не тишина (Копилка 12.10, sofronovaaaaaa #131).
        if (
          mode === "awaiting_payment" &&
          s.customer.state.pay_link === "pdm" &&
          !isFromRussia(text)
        ) {
          await setMode(s, { mode: "choose_pay" });
          if (!(await resumePendingPayChoice(s))) await setMode(s, { mode: "awaiting_payment" });
        }
        return "question";
      }
      // «3» сразу после заказа — не товар 003: сначала про ждущий оплаты заказ
      // (AATeach 12.10, tskhay_sasha: #1432, затем второй заказ #1434).
      if (await numberWhileUnpaid(s, text)) return "handled";
      const rm = parseRemoveCommand(text);
      if (!rm && extractProductNumber(text) === null && !matchDirectCommand(text)) {
        // «Оплатила», «перевела на каспи» — сообщение об оплате: напомним про
        // чек (строгий режим — один раз и только сразу после реквизитов).
        if (isPaidReport(text) && mayHint(s)) {
          s.hint = strict(s);
          // Способ оплаты ещё не выбран — чек просить рано (заказ #76, 10.10).
          await reply(
            s,
            mode === "choose_pay"
              ? s.m.choosePayHint
              : mode === "awaiting_payment"
                ? s.m.payLinkAboveHint
                : s.m.dmReceiptPrompt,
          );
          return "question";
        }
        // Любой другой текст — вопрос продавцу: бот молчит, заказ ждёт оплаты,
        // фото чека по-прежнему принимается (выше). «Пришлите чек» на «точно
        // придёт? боюсь мошенников» и «вместе сколько?» отпугивало (AATeach 11.10).
        // Без отметки «передал»: бот ничего не сказал, и «оплатила» потом
        // по-прежнему получит просьбу о чеке. «Спасибо», эмодзи, оплата из
        // страны без способа оплаты — разбирает модель (shop/triage).
        return (
          (await triageQuestion(s, text, {
            username: msg.senderUsername,
            senderId: msg.senderId,
          })) ?? "question"
        );
      }
      break;
    }
    default:
      break;
  }

  // Страна в обычной переписке — ответ на первое сообщение правила: запомнить,
  // чтобы «Купить» не спрашивал её второй раз, и не молчать до утра.
  if (!mode || mode === "idle") {
    const answered = await countryFromChat(s, msg, text);
    if (answered) return answered;
  }

  const remove = parseRemoveCommand(text);
  if (remove && inDialog(s)) {
    if (await blockedByProofLock(s, "cart")) return "handled";
    await removeFromCart(s, remove);
    return "handled";
  }

  // Ответ на список разделов названием раздела, а не номером (Копилка, 11.10).
  // Чек на проверке (proof_lock): список разделов из прошлого не открываем.
  if (s.bot.features.catalog && !s.lock && (await pickSectionByName(s, text))) return "handled";

  const kind = classifyIncoming(text);
  switch (kind.kind) {
    case "phone": {
      // Номер — не коды товаров. Записали как контакт и в свежий заказ, продавцу —
      // уведомление. Покупателю по умолчанию не отвечаем: ответ бота делает диалог
      // прочитанным, и продавец номер пропускает (жалоба продавца 08.10).
      const phone = normalizePhone(kind.digits);
      if (!phone) return "question";
      const saved = await noteChatPhone(s.ctx, s.customer, phone);
      s.customer = saved.customer;
      if (!saved.fresh) return "handled";
      await notifyChatPhone(s, phone);
      if (
        (await getSetting(s.ctx, CHAT_PHONE_REPLY_KEY)) === "true" &&
        !(await sellerWroteRecently(s))
      )
        await reply(s, s.m.phoneNoted, { force: true });
      return "handled";
    }
    case "product_number": {
      if (!s.bot.features.search) return "question";
      if (await blockedByProofLock(s, "PROD")) return "handled";
      return (await pickByNumber(s, kind.number)) ? "handled" : "question";
    }
    case "product_numbers": {
      if (!s.bot.features.search) return "question";
      if (await blockedByProofLock(s, "PROD")) return "handled";
      return (await pickSeveral(s, kind.numbers)) ? "handled" : "question";
    }
    case "product_tag": {
      if (!s.bot.features.search) return "question";
      if (await blockedByProofLock(s, "PROD")) return "handled";
      return (await pickByTag(s, kind.tag)) ? "handled" : "question";
    }
    case "affirmative": {
      // «Только по заказам»: «да» в переписке с продавцом бота не будит.
      if (!s.bot.features.catalog || s.bot.scope === "purchases") return "question";
      if (await blockedByProofLock(s, "catalog")) return "handled";
      await showCatalog(s, null, 0, true);
      return "handled";
    }
    case "dismissal": {
      // Разговор закрыт — не начинать его заново приветствием. «Спасибо» после
      // выдачи — один короткий ответ (решение Якова 11.10, 8б); что это
      // благодарность, а не «нет», решает модель (core/postpay).
      const { postPayAssist } = await import("./postpay.server");
      await postPayAssist(s, text, { thanksOnly: true }).catch((e) =>
        console.warn(`[postpay:${s.ctx.tenant.id}] благодарность: ${String(e)}`),
      );
      return "handled";
    }
    case "question": {
      if (await listWordsHint(s)) return "handled";
      // После оплаты: «отправьте на почту», «не пришло» — понимает модель (core/postpay).
      const { postPayAssist } = await import("./postpay.server");
      const after = await postPayAssist(s, text);
      if (after) return after;
      // «Спасибо», эмодзи, «+» — без обращения; оплата из страны без способа
      // оплаты — честный ответ и вопрос продавцу (Копилка 12.10, shop/triage).
      return (
        (await triageQuestion(s, text, { username: msg.senderUsername, senderId: msg.senderId })) ??
        "question"
      );
    }
  }
}

/**
 * Последним бот прислал список «напишите номер», а в ответ — слова: один раз
 * подсказываем про номер (мог попасть сюда случайно). Следующая такая
 * реплика уходит продавцу как обычно; новый список — новая подсказка.
 */
async function listWordsHint(s: Shop): Promise<boolean> {
  // Если включён ИИ-консультант — реплика (приветствие, вопрос) идёт ему, а не шаблонная заглушка.
  const { consultantEnabled } = await import("@/core/consultant/engine.server");
  if (await consultantEnabled(s.ctx)) return false;
  const mem = memory(s.customer);
  const list = mem.list;
  if (!list || mem.hinted || !s.bot.features.catalog) return false;
  const listAt = Date.parse(list.at);
  const replyAt = Date.parse(String(mem.last_reply_at ?? ""));
  if (!(Date.now() - listAt < LIST_TTL_MS)) return false;
  // Список — последнее, что прислал бот (его отметка ставится перед отправкой).
  if (!Number.isFinite(replyAt) || replyAt - listAt > 60_000) return false;
  // Несколько реплик разом (вебхуки идут параллельно) — подсказка одна: её
  // получает тот, кто первым поставил метку на этот список (AATeach 12.10, три
  // одинаковых подсказки dusembina_irina). Остальные и сбой метки — как вопрос.
  const { claimZernioMessage } = await import("../message-claim.server");
  const claim = await claimZernioMessage(
    s.ctx,
    `list-hint:${s.customer.userKey}:${list.at}`,
    crypto.randomUUID(),
    s.conversationId,
  );
  if (claim !== "won") return false;
  s.hint = true;
  return reply(s, s.m.listNumberHint, { force: true });
}

/**
 * Корзина из каталога Meta: позиции сопоставляются с товарами админки по
 * retailer id (id товара, номер или название). Совпало — в корзину и сразу к
 * оформлению; нет — продавцу в Telegram текстом, покупателю «передал».
 */
async function handleNativeCart(s: Shop, order: NativeOrder): Promise<ShopOutcome> {
  const { allActiveProducts } = await import("@/core/catalog/active");
  const products = await allActiveProducts<{ id: string; name: string; keywords: string | null }>(
    s.ctx,
    "id, name, keywords",
  );
  const match = matchNativeItems(order.items, products);
  const who = s.customer.username
    ? `@${s.customer.username}`
    : s.customer.firstName || s.customer.userKey;
  if (match.unmatched.length) {
    await notifyAdminsHtml(
      s.ctx,
      describeNativeCart(escapeHtml(who), match.unmatched, order.note) +
        (match.matched.length
          ? `\n\nОстальные позиции (${match.matched.map((m) => m.name).join(", ")}) бот положил в корзину покупателя.`
          : ""),
      { kind: "native_cart" },
    ).catch(() => 0);
  }
  if (!match.matched.length) {
    await reply(s, plain(s.m.nativeCartForwarded), { force: true });
    return "handled";
  }
  let added = 0;
  for (const m of match.matched)
    for (let i = 0; i < Math.min(m.quantity, 20); i++)
      if ((await addToCart(s.ctx, s.customer, m.productId)) === "ok") added++;
  if (!added) {
    await reply(s, plain(s.m.nativeCartForwarded), { force: true });
    return "handled";
  }
  // Покупатель увидит, что бот понял корзину, ещё до вопросов оформления.
  const card = await cartCard(s.ctx, s.customer, s.locale, s.inboundAt);
  if (card) await reply(s, card, { force: true });
  await startCheckout(s);
  return "handled";
}

/**
 * Голосовое, стикер, видео и фото вне оплаты (Б6). Консультант ИИ сам
 * разбирает такие сообщения — ему не мешаем. Голосовое/стикер/видео: в
 * разговоре с ботом один ответ «понимаю только текст» за 10 минут; в
 * обычной переписке с продавцом бот молчит (строгий режим). Фото, не
 * чек: продавцу в Telegram, покупателю — одно «передал».
 */
async function handleNonText(s: Shop, msg: ParsedZernioMessage): Promise<ShopOutcome> {
  const kind = nonTextKind(msg.attachments);
  if (!kind) return "question";
  const consultant = await import("@/core/consultant/engine.server");
  if (await consultant.consultantEnabled(s.ctx)) return "question";
  if (kind === "photo") {
    const { notifyAdminsHtml } = await import("@/channels/telegram/notify");
    const { sellerLocale } = await import("@/core/catalog/low-stock");
    const locale = await sellerLocale(s.ctx).catch(
      () => s.ctx.tenant.settings.default_locale ?? "ru",
    );
    const who = s.customer.username
      ? `@${s.customer.username}`
      : s.customer.firstName || s.customer.userKey;
    const urls = msg.attachments.map((a) => a.url).filter((u): u is string => Boolean(u));
    if (await serviceNoticeEnabled(s.ctx, "photoNotReceipt"))
      await notifyAdminsHtml(
        s.ctx,
        SELLER_PHOTO[locale](escapeHtml(who), PLATFORM_LABEL[s.platform]),
        { kind: "question", photos: urls.slice(0, 10) },
      ).catch(() => 0);
    if (inDialog(s) && (await claimNonTextReply(s)))
      await reply(s, PHOTO_FORWARDED[s.locale], { force: true });
    return "handled";
  }
  if (!inDialog(s)) return "question";
  if (await claimNonTextReply(s))
    await reply(s, TEXT_ONLY[s.locale], {
      force: true,
      buttons: [BTN.catalog(s.m), BTN.cart(s.m)],
    });
  return "handled";
}

/** Метка «ответили на не-текст» — условная запись до отправки: из двух вебхуков отвечает один. */
async function claimNonTextReply(s: Shop): Promise<boolean> {
  const claimed = await claimStateSection(s.ctx, s.customer, "direct", (cur) => {
    const at = Date.parse(String(cur.nontext_at ?? ""));
    if (Number.isFinite(at) && Date.now() - at < NON_TEXT_WINDOW_MS) return null;
    return { ...cur, nontext_at: new Date().toISOString() };
  });
  if (!claimed) return false;
  s.customer = claimed;
  return true;
}

/** «Как в прошлый раз»: последний оплаченный заказ в корзину по текущим ценам и остаткам (Б11). */
async function reorderLast(s: Shop): Promise<ShopOutcome> {
  const order = await lastPaidOrder(s.ctx, s.customer);
  if (!order) {
    // Слово «повторить» в переписке с продавцом, где бот не говорил, — не наше.
    if (!inDialog(s)) return "question";
    await reply(s, s.m.reorderNoPaid, { force: true, buttons: [BTN.catalog(s.m)] });
    return "handled";
  }
  await reorderFrom(s, order);
  return "handled";
}

async function reorderFrom(s: Shop, order: OrderWithItems) {
  const report = await reorderReport(s.ctx, s.customer, order);
  const missing = report.short.length ? plain(s.m.reorderShort(shortLabels(report.short))) : "";
  if (!report.added) {
    await reply(s, [plain(s.m.reorderNothing), missing].filter(Boolean).join("\n"), {
      force: true,
      buttons: [BTN.catalog(s.m)],
    });
    return;
  }
  await showCart(
    s,
    true,
    [plain(s.m.reorderDone(report.added)), missing].filter(Boolean).join("\n"),
  );
}

/**
 * Номер из переписки: в последний заказ за неделю (если там пусто) и продавцу в
 * Telegram. Сбой записи в заказ не мешает уведомлению — номер уже в состоянии.
 */
async function notifyChatPhone(s: Shop, phone: string): Promise<void> {
  const order = await noteOrderContact(s.ctx, s.customer, phone).catch((e: unknown) => {
    console.error(`[zernio:${s.ctx.tenant.id}] номер в заказ: ${String(e)}`);
    return null;
  });
  if (!(await serviceNoticeEnabled(s.ctx, "chatPhone"))) return;
  const { sellerLocale } = await import("@/core/catalog/low-stock");
  const locale = await sellerLocale(s.ctx).catch(
    () => s.ctx.tenant.settings.default_locale ?? "ru",
  );
  const who = s.customer.username
    ? `@${s.customer.username}`
    : s.customer.firstName || s.customer.userKey;
  await notifyAdminsHtml(
    s.ctx,
    SELLER_PHONE[locale](escapeHtml(who), PLATFORM_LABEL[s.platform], escapeHtml(phone), order),
    { kind: "question" },
  ).catch(() => 0);
}

/**
 * «Купить» из автоматизации Instagram: товар сразу в корзину, в ответ — корзина
 * с «Оформить заказ» первой кнопкой. Уже лежит (повторное нажатие) — корзина
 * без второго добавления. Варианты, нет в наличии, недоступен — обычная
 * карточка: там выбор варианта или «Сообщить о поступлении».
 */
async function buyFromPost(s: Shop, p: Product): Promise<void> {
  if (await inCart(s.ctx, s.customer, p.id)) return showCart(s, true);
  const r = await addToCart(s.ctx, s.customer, p.id, null);
  if (r === "ok") return showCart(s, true, plain(s.m.added));
  if (r === "mixed_cart") {
    await reply(s, s.m.mixedCart, { force: true, buttons: [BTN.cart(s.m), BTN.catalog(s.m)] });
    return;
  }
  await sendProductCard(s, p, true);
}

/** Быстрая покупка по автоматизации Instagram (features.express) — при включённых корзине и оформлении. */
function expressOn(s: Shop): boolean {
  const f = s.bot.features;
  return f.express && f.cart && f.checkout;
}

/**
 * Быстрая покупка: товар правила автоматизации сразу становится заказом —
 * одно сообщение с суммой и кнопками оплаты, без корзины и «Оформить заказ».
 * В BotHelp у Копилки русоведа было два шага, у нас пять — покупатели
 * путались и уходили в каталог (09.10: ~80 обращений, 0 оплат). Корзина —
 * только этот товар: покупатель пришёл за ним. Товар с вариантами или не в
 * продаже — обычная карточка. Цены во всех валютах — страна с суммами
 * остаётся единственным шагом до оплаты (finishCheckout).
 */
async function expressBuy(s: Shop, p: Product, card = true): Promise<boolean> {
  if (await resumeExpressOrder(s, p.id)) return true;
  if (await alreadyBoughtExpress(s, p.id)) return true;
  const mode = s.customer.state.mode;
  if (mode && mode !== "idle") await setMode(s, { mode: "idle" });
  await clearCart(s.ctx, s.customer);
  const r = await addToCart(s.ctx, s.customer, p.id, null);
  if (r !== "ok") {
    if (card) await sendProductCard(s, p, true);
    return false;
  }
  await continueCheckout(s);
  return true;
}

function opaqueBuyTap(s: Shop, msg: ParsedZernioMessage): string | null {
  if (msg.metadata?.zernioOpaqueButtonTap !== true || !isBuyButtonTitle(msg.text)) return null;
  const offer = (s.customer.state.consultant as { buy_offer?: unknown } | undefined)?.buy_offer;
  if (!offer || typeof offer !== "object") return null;
  const { productId, variantId } = offer as { productId?: unknown; variantId?: unknown };
  if (typeof productId !== "string" || !productId) return null;
  return buyButtonPayload(productId, typeof variantId === "string" ? variantId : null);
}

/**
 * Нажатие «Купить» под ответом консультанта (shop/buy-button): товар — или
 * выбранный вариант — сразу становится заказом с кнопками оплаты, как
 * быстрая покупка. Повторное нажатие на неоплаченный заказ того же товара
 * возвращает к его оплате (resumeExpressOrder), второго заказа нет. Вариант
 * пропал из каталога или товар не в продаже — обычная карточка с выбором.
 */
async function consultantBuy(s: Shop, p: Product, variantId: string | null): Promise<void> {
  const variants = sortedVariants(p);
  // Нажатие без payload берёт вариант из state.buy_offer — там может быть название.
  const variant = findOfferVariant(variants, variantId);
  if (variants.length && !variant) {
    await sendProductCard(s, p, true);
    return;
  }
  if (await resumeExpressOrder(s, p.id)) return;
  const mode = s.customer.state.mode;
  if (mode && mode !== "idle") await setMode(s, { mode: "idle" });
  await clearCart(s.ctx, s.customer);
  const r = await addToCart(s.ctx, s.customer, p.id, variant ? variant.id : null);
  if (r !== "ok") {
    await sendProductCard(s, p, true);
    return;
  }
  await continueCheckout(s);
}

/**
 * «+» или кодовое слово по правилу автоматизации с кнопкой «Купить»: вместо
 * второго сообщения правила — сразу заказ (expressBuy). false — быстрая
 * покупка тут не работает (выключена, магазина в переписке нет, товара нет),
 * пусть уходит обычное второе сообщение с «Купить».
 */
export async function expressFromAutomation(
  ctx: TenantContext,
  customer: Customer,
  p: { conversationId: string; accountId: string; productId: string },
  transport: ZernioTransport = liveTransport,
): Promise<boolean> {
  if (!ctx.tenant.modules.dm_shop) return false;
  if (ctx.tenant.status === "paused" || ctx.tenant.status === "suspended") return false;
  const { loadDirectBotSettings } = await import("@/core/instagram/direct-bot-settings");
  const bot = await loadDirectBotSettings(ctx, "instagram");
  if (!bot.enabled || !bot.features.express || !bot.features.cart || !bot.features.checkout)
    return false;
  const product = await getProduct(ctx, p.productId);
  if (!product) return false;
  const locale = localeOf(ctx, customer);
  const s: Shop = {
    ctx,
    customer,
    transport,
    conversationId: p.conversationId,
    accountId: p.accountId,
    platform: "instagram",
    locale,
    m: directCopy(ctx.tenant, "instagram", locale),
    bot,
    inboundAt: null,
    why: "быстрая покупка по автоматизации",
  };
  // Чек по прошлому заказу на проверке (proof_lock): новый заказ не оформляем.
  const lock = await loadProofLock(s);
  if (lock) {
    s.lock = lock;
    await replyLocked(s, lock);
    return true;
  }
  return expressBuy(s, product, false);
}

/** Шаг «почта» без почты: к стране (если её нет) или сразу к оплате. */
async function skipEmail(s: Shop): Promise<void> {
  await remember(s, { email_skipped: true }, { mode: "idle" });
  const cc = s.customer.state.country_code;
  if (!cc) await askCountry(s, true);
  else await finishCheckout(s, cc);
}

/** Продавец вёл диалог руками за последние 30 минут. Не прочитали переписку — считаем, что нет. */
async function sellerWroteRecently(s: Shop): Promise<boolean> {
  try {
    const tail = await s.transport.tail(s.accountId, s.conversationId);
    const ours = memory(s.customer).last_reply;
    return sellerWroteWithin(tail, SELLER_ACTIVE_MS, ours ? [ours] : []);
  } catch (e) {
    console.warn(`[zernio-shop] переписка не прочитана ${s.customer.userKey}: ${String(e)}`);
    return false;
  }
}

/** Выключенная продавцом часть магазина: команда и кнопка не отвечают, реплика уходит как вопрос. */
function featureAllows(s: Shop, command: DirectCommand | string): boolean {
  const f = s.bot.features;
  switch (command) {
    case "catalog":
    case "CATALOG":
    case "CAT":
    case "PCAT":
    case "PROD":
      return f.catalog;
    case "CBUY":
      return f.cart && f.checkout && f.buy_button;
    case "cart":
    case "CART":
    case "BUY":
    case "CLEAR":
    case "reorder":
    case "REORDER":
      return f.cart;
    case "checkout":
    case "CHECKOUT":
    case "PAY":
    case "FT":
    case "NOTE":
    case "KINV":
    case "GIFT":
    case "GIFTWRAP":
      return f.checkout;
    case "quiz":
    case "QUIZ":
      return s.ctx.tenant.modules.quiz && f.catalog;
    case "points":
      // Модуль лояльности выключен — слово не наше: реплика уходит продавцу.
      return s.ctx.tenant.modules.loyalty;
    default:
      return true;
  }
}

/**
 * Быстрый вопрос Instagram (core/instagram/ice-breakers) — первое нажатие в
 * новом диалоге. Ведёт на те же команды, что и слова «каталог», «мои
 * заказы». «Как оплатить» с пустой корзиной — способы оплаты (без
 * реквизитов: они — при оформлении). «Связаться с продавцом» — просьба
 * описать вопрос и метка: следующий вопрос handle-message отдаёт продавцу.
 */
async function handleIceBreaker(s: Shop, kind: IceBreakerKind): Promise<ShopOutcome> {
  if (kind === "contact") {
    await remember(s, { contact_requested_at: new Date().toISOString() });
    await reply(s, plain(s.m.ticketPrompt), { force: true });
    return "handled";
  }
  if (kind === "catalog") return openShop(s);
  const command: DirectCommand = kind === "pay" ? "checkout" : "orders";
  if (!featureAllows(s, command)) return "question";
  if (await blockedByProofLock(s, command)) return "handled";
  const mode = s.customer.state.mode;
  if (mode && mode !== "idle" && mode !== "awaiting_proof") await setMode(s, { mode: "idle" });
  if (command === "orders") {
    await showOrders(s);
    return "handled";
  }
  if ((await listCart(s.ctx, s.customer)).length > 0) {
    await startCheckout(s);
    return "handled";
  }
  const methods = await listActivePaymentMethods(s.ctx);
  if (!methods.length) {
    await reply(s, s.m.paymentNotConfigured, { force: true });
    return "handled";
  }
  const list = methods.map((x) => `• ${x.country_name} (${x.currency})`).join("\n");
  await reply(s, plain(s.m.payMethods(list)), { force: true, buttons: [BTN.catalog(s.m)] });
  return "handled";
}

/** Магазин с начала: язык новому покупателю, иначе каталог со сбросом шага. */
async function openShop(s: Shop): Promise<ShopOutcome> {
  if (!featureAllows(s, "catalog")) return "question";
  if (await blockedByProofLock(s, "catalog")) return "handled";
  const mode = s.customer.state.mode;
  if (mode && mode !== "idle" && mode !== "awaiting_proof") await setMode(s, { mode: "idle" });
  if (await askCountryFirst(s, "catalog")) return "handled";
  await showCatalog(s, null, 0, true);
  return "handled";
}

/**
 * Страна — первым делом, чтобы цены в каталоге и карточке были в валюте
 * покупателя. Одна страна оплаты — ставим её молча; ни одной — не спрашиваем.
 * true — спросили, дальше покажет ответ на шаг (continueAfterCountry).
 */
export async function askCountryFirst(s: Shop, then: string): Promise<boolean> {
  if (s.customer.state.country_code) return false;
  const methods = await listActivePaymentMethods(s.ctx);
  if (methods.length === 1) {
    await setMode(s, {
      country_code: methods[0]!.country_code,
      country_name: methods[0]!.country_name,
    });
    return false;
  }
  if (methods.length === 0) return false;
  // Цены во всех валютах (core/pricing/all-prices): страну до оплаты не спрашиваем.
  if (await allPriceCountries(s.ctx)) return false;
  await remember(s, { after_country: then });
  await askCountry(s, false);
  return true;
}

async function continueAfterCountry(s: Shop) {
  const then = memory(s.customer).after_country;
  if (!then) return;
  await remember(s, { after_country: undefined });
  if (then === "catalog") return showCatalog(s, null, 0, true);
  const id = then.startsWith("product:") ? then.slice("product:".length) : null;
  const p = id ? await getProduct(s.ctx, id) : null;
  if (p) await sendProductCard(s, p, true);
}

async function handlePostback(s: Shop, payload: string): Promise<ShopOutcome> {
  const [head, a, b, c] = payload.split(":");
  if (head && !featureAllows(s, head)) return "question";
  if (await blockedByProofLock(s, head ?? null)) return "handled";
  switch (head) {
    case "CATALOG":
      await showCatalog(s, null, 0, true);
      return "handled";
    case "CAT":
      // Смещение из постбэка: нет, не число или меньше нуля — начало списка.
      await showCatalog(s, a || null, Math.max(0, Math.floor(Number(b ?? 0)) || 0), true);
      return "handled";
    case "PCAT": {
      const offsetNow = Math.max(0, Math.floor(Number(b ?? 0)) || 0);
      await showCatalog(s, a || null, offsetNow, true, true);
      return "handled";
    }
    case "PROD": {
      const p = a ? await getProduct(s.ctx, a) : null;
      if (!p) await reply(s, s.m.productNotFound);
      // В Instagram PROD:… приходит только с кнопки «Купить» автоматизации (в
      // WhatsApp — ещё и строка списка каталога): покупатель уже выбрал товар.
      else if (s.platform === "instagram" && expressOn(s)) await expressBuy(s, p);
      else if (s.platform === "instagram" && s.bot.features.cart) await buyFromPost(s, p);
      else await sendProductCard(s, p, true);
      return "handled";
    }
    case "CBUY": {
      // Кнопка «Купить» под ответом консультанта: нажатие — согласие, сразу заказ и оплата.
      const p = a ? await getProduct(s.ctx, a) : null;
      if (!p) await reply(s, s.m.productNotFound);
      else await consultantBuy(s, p, b || null);
      return "handled";
    }
    case "BUY":
      // Четвёртая часть «u» — кнопка из «С этим берут»: добавление идёт в итоги допродажи.
      if (a) await addAndShowCart(s, a, b || null, c === "u");
      return "handled";
    case "CART":
      await showCart(s, true);
      return "handled";
    case "CLEAR":
      await clearCart(s.ctx, s.customer);
      await reply(s, s.m.cartCleared, { force: true, buttons: [BTN.catalog(s.m)] });
      return "handled";
    case "CHECKOUT":
      await startCheckout(s);
      return "handled";
    case "QUIZ":
      await startQuiz(s);
      return "handled";
    case "ORDERS":
      await showOrders(s);
      return "handled";
    case "WAIT": {
      if (!a || !s.ctx.tenant.modules.waitlist) return "question";
      const { joinWaitlist } = await import("@/core/waitlist/waitlist");
      s.customer = await joinWaitlist(s.ctx, s.customer, a);
      await reply(s, plain(s.m.waitlistJoined), { force: true, buttons: [BTN.catalog(s.m)] });
      return "handled";
    }
    case "REORDER": {
      // Без номера — последний оплаченный заказ («повторить» кнопкой); с номером — свой заказ из «Моих заказов».
      if (!a) return reorderLast(s);
      const order = await getOrder(s.ctx, Number(a));
      if (!order || order.telegram_id !== s.customer.telegramId) return "handled";
      await reorderFrom(s, order);
      return "handled";
    }
    case "FT":
      if (a === "pickup" || a === "delivery") {
        await setMode(s, { checkout_fulfillment_type: a });
        await askFulfillmentDate(s);
      }
      return "handled";
    case "NOTE":
      await finishAfterNote(s, null);
      return "handled";
    case "KINV": {
      const { kaspiInvoiceButton } = await import("./kaspi-invoice.server");
      return kaspiInvoiceButton(s, a ?? "");
    }
    case "EMAIL": {
      if (s.customer.state.mode !== "awaiting_email") return "handled";
      await skipEmail(s);
      return "handled";
    }
    case "GIFTWRAP": {
      const cc = s.customer.state.country_code;
      if (s.customer.state.mode !== "awaiting_gift_wrap" || !cc) return "handled";
      await setMode(s, { mode: "idle", gift_wrap: a === "yes" });
      await finishCheckout(s, cc);
      return "handled";
    }
    case "GIFT": {
      const cc = s.customer.state.country_code;
      const mode = s.customer.state.mode;
      if (a === "skip") {
        if (mode !== "awaiting_gift_message") return "handled";
        await finishAfterGift(s, null);
        return "handled";
      }
      if (mode !== "awaiting_gift_choice" || !cc) return "handled";
      await afterGiftChoice(s, cc, a === "yes");
      return "handled";
    }
    case "LOYALTY": {
      const cc = s.customer.state.country_code;
      if (s.customer.state.mode !== "awaiting_points_choice" || !cc) return "handled";
      await setMode(s, { mode: "idle", use_points: a === "yes" });
      await finishCheckout(s, cc);
      return "handled";
    }
    case "PAY": {
      const kind = a === "kaspi" || a === "rk" || a === "pdm" ? a : "manual";
      const state = s.customer.state;
      const selectedKind =
        state.mode === "awaiting_proof"
          ? "manual"
          : state.mode === "awaiting_payment"
            ? state.pay_link === "pdm" || state.pay_link === "rk"
              ? state.pay_link
              : state.pay_link == null
                ? "kaspi"
                : null
            : null;
      if (selectedKind === kind) {
        await reply(s, s.m.payMethodAlreadySelected, { force: true });
        return "handled";
      }
      await choosePayment(s, kind);
      return "handled";
    }
    default:
      // Чужой postback (например, из comment-автоматизации Zernio) — не наш.
      return "question";
  }
}
