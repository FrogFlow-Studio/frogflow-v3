/**
 * Входы хода: уроки, пуск по ссылке /start, блокировка покупателя.
 */

import { CATALOG, WORD_TEXTS } from "../buyer-texts";
import { issueCabinetLink, sha256 } from "../../core/access/access";
import type { V4Db } from "../../core/db";
import { enterGiveaway, giveawayFromStart, publicGiveaway } from "../../core/giveaways";
import { blockedButton, blockedText, buyerIsBlocked } from "../../seller/milestone";
import { giveawayCard, deliverPlan, type CardChannel, type CardLang } from "../card";
import {
  buyerLessons,
  completeFromChat,
  earlierUndone,
  lessonAheadNote,
  lessonChatCard,
  lessonCut,
  lessonMarked,
  lessonQuizNeeded,
  lessonsCard,
  type BuyerLesson,
} from "../lessons-chat";
import { type CheckoutShop } from "../checkout-card";
import { buyerLives, livesButton, livesCard, shownLives } from "../lives-chat";
import {
  ShopReferral,
  moduleOn,
  ShopMemory,
  NON_TEXT_WINDOW_MS,
  ShopTap,
  ShopTurnResult,
  type ShopTurnInput,
} from "./memory";
import { spokenLang, quiet, show, buyerOf, cardLang, referralPercent } from "./common";
import { handoffBasket, openProduct } from "./catalog";

/** Уроки ученика в чате (069). */
function lessonsOf(db: V4Db, botId: string, buyerId: string): Promise<BuyerLesson[]> {
  return buyerLessons(db, botId, buyerId);
}

export async function lessonsTurn(
  db: V4Db,
  input: ShopTurnInput,
  memory: ShopMemory,
  action:
    | { kind: "list" }
    | { kind: "lives" }
    | { kind: "open"; lessonId: string }
    | { kind: "done"; lessonId: string },
): Promise<ShopTurnResult> {
  const buyerId = await buyerOf(db, input);
  const spoken = await spokenLang(db, input);
  const lang: CardLang = spoken === "kk" || spoken === "en" || spoken === "uz" ? spoken : "ru";
  // Эфиры курса (157): расписание по действующим доступам.
  if (action.kind === "lives")
    return show(
      input.channel,
      memory,
      livesCard(await buyerLives(db, input.botId, buyerId), lang, input.shop.timezone),
    );
  if (action.kind === "list") {
    const card = lessonsCard(await lessonsOf(db, input.botId, buyerId), lang, input.shop.timezone);
    // У кого есть эфиры — кнопка «📅 Эфиры» под уроками.
    if (card.screen === "lesson" && shownLives(await buyerLives(db, input.botId, buyerId)).length)
      card.buttons = [...card.buttons, livesButton(lang)];
    return show(input.channel, memory, card);
  }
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
    else if (r === "quiz") note = lessonQuizNeeded(lang);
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
export async function startPayload(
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
  // Ссылка продавца ?start=bday (модуль funnel, как v3): покупатель сам пишет день рождения.
  if (input.payload === "bday" && moduleOn(input.shop.modules, "funnel")) {
    input.memory.bdayAt = Date.now();
    const l = cardLang(await spokenLang(db, input));
    return show(input.channel, input.memory, {
      screen: "catalog",
      text: WORD_TEXTS.BDAY_ASK[l],
      buttons: [],
    });
  }
  // Корзина с сайта (154): позиции под одноразовым токеном, забираются один раз.
  const handoff = /^wc_([0-9a-f]{32})$/.exec(input.payload);
  if (handoff) {
    const rows = await db.call("claim_cart_handoff", {
      p_bot_id: input.botId,
      p_token_sha256: sha256(handoff[1]!),
      p_buyer_id: buyerId,
    });
    const items = rows[0]?.claim_cart_handoff;
    // Чужая, старая или уже забранная ссылка — обычный /start с каталогом.
    if (!Array.isArray(items)) return null;
    return handoffBasket(db, input, handoffIds(items));
  }
  const product = /^p_([0-9a-f-]{36})$/i.exec(input.payload);
  if (product) return openProduct(db, { ...input, productId: product[1]!.toLowerCase() });
  return null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Позиции корзины сайта → id товаров (вариант, если выбран), по штуке на единицу, до 40. */
export function handoffIds(items: unknown[]): string[] {
  const out: string[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = typeof r.product_variant_id === "string" ? r.product_variant_id : r.product_id;
    if (typeof id !== "string" || !UUID_RE.test(id)) continue;
    const q = Math.max(1, Math.min(5, Math.floor(Number(r.quantity) || 1)));
    for (let i = 0; i < q && out.length < 40; i++) out.push(id.toLowerCase());
  }
  return out;
}

/**
 * Заблокированный продавцом покупатель (055): на любом ходе — не только на /start —
 * один ответ «вы заблокированы» с кнопкой «написать продавцу». Можно: эта кнопка
 * («human»), обновление заказа и чек по уже открытому заказу (деньги не теряем).
 * На слова и фото ответ не чаще раза в 10 минут, дальше тишина.
 */
export async function blockedTurn(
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
