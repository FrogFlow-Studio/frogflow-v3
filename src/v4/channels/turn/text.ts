/**
 * Слова покупателя: явный порядок разбора (разбор 8.9). Каждый шаг либо отвечает,
 * либо пропускает фразу дальше (null). Порядок решает судьбу фразы, поэтому он
 * записан списком TEXT_STEPS и проверяется тестом: «уроки» раньше воронки,
 * промокод раньше «я оплатил», воронка раньше корзины и поиска.
 */

import { CATALOG, parkedBuyerStep, REPLY_TEXTS, WORD_TEXTS } from "../buyer-texts";
import { parseBirthdayDay, setBuyerBirthday } from "../../core/birthday";

import { withHandoffNote, withTicketNo } from "./ticket";
import { isQuizWord, quizTurn } from "../quiz-chat";
import { openCase } from "../../core/cases/cases";
import type { V4Db } from "../../core/db";
import { orderPromo } from "../../core/promo";
import { deliverPlan, type CardButton } from "../card";
import { isParkedModel } from "../../agent/model";
import { runAgent } from "../../agent/run";
import type { ShownButton } from "../../agent/conversation";
import { sellerRole } from "../../seller/role";
import { sellerSettings } from "../../seller/settings";
import { checkoutView, pressCheckout, typeCheckout, typeDate } from "../checkout-card";
import { isLessonsWord } from "../lessons-chat";
import { isLivesWord } from "../lives-chat";
import { optOutCommand } from "@/core/customers/opt-out";
import {
  HUMAN_REPLY,
  LIST_HINT,
  isCatalogWord,
  isGiftWord,
  isHumanCallWord,
  isInviteWord,
  isPaidReport,
  isPromoWord,
  isReorderWord,
  languageWord,
} from "../words";
import { byTag, cart, catalog, foundList, inviteTurn, reorder, search, wideFound } from "./catalog";
import {
  automationStep,
  buyerOf,
  fromLaunch,
  funnelIf,
  inboundOpen,
  langKey,
  pickedChoice,
  quiet,
  rememberHuman,
  show,
  spokenLang,
} from "./common";
import { lessonsTurn } from "./entry";
import {
  LIST_HINT_MS,
  moduleOn,
  SELLER_PAUSE_MS,
  type ShopMemory,
  type ShopTurnInput,
  type ShopTurnResult,
} from "./memory";
import { orderFace, place, typedPromo } from "./order";

/** Сколько ждём дату после вопроса «когда у вас день рождения». */
const BDAY_WAIT_MS = 30 * 60_000;

/** Что знает шаг: фраза, память, вход хода и вид оформления. */
export type TextTurn = {
  db: V4Db;
  input: ShopTurnInput;
  memory: ShopMemory;
  text: string;
  now: number;
  /** Ход заново с нажатием вместо слов (номер варианта в Direct). */
  press: (data: string) => Promise<ShopTurnResult>;
};

type TextStep = (t: TextTurn) => Promise<ShopTurnResult | null> | ShopTurnResult | null;

const mods = (t: TextTurn) => t.input.shop.modules;

/** Шаги по порядку. Имя — для теста порядка и для чтения. */
export const TEXT_STEPS: readonly (readonly [string, TextStep])[] = [
  // Диалог у продавца: бот молчит.
  ["handoff", (t) => (t.memory.handoff ? quiet(t.memory) : null)],
  // «+» на правило Zernio — его вторая ступень.
  ["automation", (t) => automationStep(t.input, t.memory)],
  // Номер варианта шага оформления в Direct — как нажатие кнопки.
  [
    "choice",
    (t) => {
      const choice = pickedChoice(t.memory, t.text, t.now);
      return choice ? t.press(choice) : null;
    },
  ],
  // Оформление ждёт текст (адрес, телефон, пожелание).
  [
    "checkout_text",
    (t) => {
      if (!checkoutView(t.memory.draft, t.input.shop).needText) return null;
      const next = typeCheckout(t.memory.draft, t.text, t.input.shop);
      t.memory.draft = next.draft;
      if (next.done && t.memory.offerId) return place(t.db, t.input);
      return show(t.input.channel, t.memory, next.card);
    },
  ],
  // Дата словами на шаге даты (11.7): «24.12» — как нажатие этой даты.
  [
    "checkout_date",
    (t) => {
      const next = typeDate(t.memory.draft, t.text, t.input.shop);
      if (!next) return null;
      t.memory.draft = next.draft;
      if (next.done && t.memory.offerId) return place(t.db, t.input);
      return show(t.input.channel, t.memory, next.card);
    },
  ],
  // День рождения после ссылки ?start=bday: ответ ждём 30 минут.
  [
    "birthday",
    async (t) => {
      const at = t.memory.bdayAt;
      if (at === undefined) return null;
      if (t.now - at > BDAY_WAIT_MS) {
        delete t.memory.bdayAt;
        return null;
      }
      const l = langKey(t.memory);
      const day = parseBirthdayDay(t.text);
      if (!day)
        return show(t.input.channel, t.memory, {
          screen: "catalog",
          text: WORD_TEXTS.BDAY_BAD[l],
          buttons: [],
        });
      const r = await setBuyerBirthday(t.db, t.input.botId, await buyerOf(t.db, t.input), day);
      if (!r.ok) throw new Error(`v4:${r.code}`);
      delete t.memory.bdayAt;
      return show(t.input.channel, t.memory, {
        screen: "catalog",
        text: WORD_TEXTS.BDAY_SAVED[l],
        buttons: [{ label: CATALOG[l], data: "catalog" }],
      });
    },
  ],
  // «Стоп», «отписаться», «подписаться» (149): реклама выкл/вкл, как в v3.
  [
    "opt_out",
    (t) => {
      const cmd = optOutCommand(t.text);
      return cmd ? t.press(cmd === "unsubscribe" ? "unsub" : "resub") : null;
    },
  ],
  // Продавец отвечал руками недавно: свободный текст ему, кроме «каталог».
  [
    "seller_talking",
    (t) =>
      t.memory.sellerAt !== undefined &&
      t.now - t.memory.sellerAt < SELLER_PAUSE_MS &&
      !isCatalogWord(t.text)
        ? quiet(t.memory)
        : null,
  ],
  // Язык словами на шаге языка.
  [
    "checkout_lang",
    (t) => {
      const view = checkoutView(t.memory.draft, t.input.shop);
      const spoken = t.memory.offerId && view.needLang ? languageWord(t.text) : null;
      if (!spoken) return null;
      const next = pressCheckout(t.memory.draft, `lang:${spoken}`, t.input.shop);
      t.memory.draft = next.draft;
      if (next.done) return place(t.db, t.input);
      return show(t.input.channel, t.memory, next.card);
    },
  ],
  [
    "human",
    async (t) => {
      if (!isHumanCallWord(t.text)) return null;
      const buyerId = await buyerOf(t.db, t.input);
      await rememberHuman(t.db, t.input.botId, t.memory);
      const shown = show(t.input.channel, t.memory, {
        screen: "catalog",
        text: HUMAN_REPLY[langKey(t.memory)],
        buttons: [],
      });
      return moduleOn(mods(t), "helpdesk")
        ? withTicketNo(t.db, t.input.botId, buyerId, t.memory, shown)
        : withHandoffNote(t.db, t.input.botId, t.memory, shown, { said: true });
    },
  ],
  [
    "catalog",
    (t) =>
      isCatalogWord(t.text)
        ? catalog(
            t.db,
            t.input.botId,
            t.input.channel,
            t.memory,
            undefined,
            undefined,
            moduleOn(mods(t), "quiz"),
          )
        : null,
  ],
  [
    "lessons",
    (t) => (isLessonsWord(t.text) ? lessonsTurn(t.db, t.input, t.memory, { kind: "list" }) : null),
  ],
  [
    "lives",
    (t) => (isLivesWord(t.text) ? lessonsTurn(t.db, t.input, t.memory, { kind: "lives" }) : null),
  ],
  [
    "quiz",
    (t) =>
      isQuizWord(t.text) && moduleOn(mods(t), "quiz")
        ? quizTurn(t.db, t.input, t.memory, "quiz")
        : null,
  ],
  ["reorder", (t) => (isReorderWord(t.text) ? reorder(t.db, t.input, t.memory) : null)],
  [
    "invite",
    (t) =>
      isInviteWord(t.text) && moduleOn(mods(t), "referral") ? inviteTurn(t.db, t.input) : null,
  ],
  ["tag", (t) => byTag(t.db, t.input, t.memory, t.text)],
  // Код в открытом заказе.
  [
    "promo_code",
    (t) =>
      t.memory.orderId
        ? typedPromo(t.db, t.input.botId, t.memory, t.text, t.input.channel, mods(t))
        : null,
  ],
  // «Есть промокод» словами (разбор 33.4): в открытом заказе — поле промокода,
  // без заказа — как его ввести. Модуля coupons нет — слово идёт дальше.
  [
    "promo_word",
    async (t) => {
      if (!isPromoWord(t.text) || !moduleOn(mods(t), "coupons")) return null;
      if (!t.memory.orderId)
        return show(t.input.channel, t.memory, {
          screen: "catalog",
          text: WORD_TEXTS.PROMO_HOW[langKey(t.memory)],
          buttons: [],
        });
      if (!(await orderPromo(t.db, t.input.botId, t.memory.orderId)).can) return null;
      t.memory.askPromo = true;
      t.memory.askReceipt = false;
      return orderFace(t.db, t.input.botId, t.input.channel, t.memory, mods(t));
    },
  ],
  [
    "paid_report",
    (t) => {
      if (!t.memory.orderId || !isPaidReport(t.text)) return null;
      t.memory.askReceipt = true;
      return orderFace(t.db, t.input.botId, t.input.channel, t.memory, mods(t));
    },
  ],
  [
    "funnel",
    async (t) => {
      const lang = await spokenLang(t.db, t.input);
      const run = await funnelIf(mods(t), t.db, {
        botId: t.input.botId,
        channel: t.input.channel,
        chatId: t.input.chatId,
        triggerKind: "keyword",
        triggerValue: t.text,
        windowOpen: inboundOpen(t.input),
        lang,
        messageId: t.memory.messageId,
        eventId: t.input.eventId ?? t.input.chatId,
      });
      return fromLaunch(t.memory, run);
    },
  ],
  ["cart", (t) => cart(t.db, t.input, t.memory, t.text)],
  ["search", (t) => search(t.db, t.input, t.memory, t.text)],
  // «У меня сертификат» (33.4): товара с таким словом нет — сертификат применяет
  // продавец (redeem_gift в панели), зовём его так же, как «позовите человека».
  [
    "gift",
    async (t) => {
      if (!isGiftWord(t.text) || !moduleOn(mods(t), "gift_certificates")) return null;
      await buyerOf(t.db, t.input);
      await rememberHuman(t.db, t.input.botId, t.memory);
      return show(t.input.channel, t.memory, {
        screen: "catalog",
        text: WORD_TEXTS.GIFT_TO_SELLER[langKey(t.memory)],
        buttons: [],
      });
    },
  ],
  // ИИ-продавец (разбор 20.4): слова, которые не разобрали каталог, поиск, уроки и
  // воронка. Модель на стоянке или ИИ не подключён — шаг молчит, ход как раньше.
  // ИИ выключен у покупателя, не узнан или только эмодзи — дальше, к продавцу;
  // повтор вебхука, блок, разговор у продавца, очередь — тишина.
  [
    "agent",
    async (t) => {
      const agent = t.input.agent;
      if (!agent || isParkedModel(agent.model)) return null;
      const buyerId = await buyerOf(t.db, t.input);
      const r = (agent.result ??= await runAgent({
        db: t.db,
        ...(agent.walletDb ? { walletDb: agent.walletDb } : {}),
        ...(agent.fastModel ? { fastModel: agent.fastModel } : {}),
        role: sellerRole(),
        model: agent.model,
        markupBp: agent.markupBp,
        botId: t.input.botId,
        buyerId,
        mode: "live",
        channel: t.input.channel,
        externalId: agent.externalId,
        text: t.text,
        now: new Date(t.now),
      }));
      if (r.kind === "silent") {
        return r.reason === "ai_off" || r.reason === "unknown_buyer" || r.reason === "emoji"
          ? null
          : quiet(t.memory);
      }
      const text = r.replies
        .map((x) => x.text.trim())
        .filter(Boolean)
        .join("\n\n");
      const buttons = agentButtons(r.replies.flatMap((x) => x.buttons));
      if (!text && buttons.length === 0) return quiet(t.memory);
      return {
        memory: t.memory,
        delivery: deliverPlan(t.input.channel, { screen: "catalog", text, buttons }, null),
        silent: false,
      };
    },
  ],
  // Direct: список был недавно, а покупатель написал словами — одна подсказка про
  // номер; дальше слова — продавцу (v3: Копилка 09.10, AATeach 12.10).
  // Заказ уже открыт (ждём оплату или чек) — список устарел, слова идут продавцу.
  [
    "list_hint",
    (t) => {
      const m = t.memory;
      if (
        t.input.channel === "telegram" ||
        m.orderId ||
        m.listedAt === undefined ||
        m.listHinted ||
        t.now - m.listedAt >= LIST_HINT_MS
      )
        return null;
      m.listHinted = true;
      return show(t.input.channel, m, {
        screen: "catalog",
        text: LIST_HINT[langKey(m)],
        buttons: [],
      });
    },
  ],
  // Telegram: продавец не видит переписку бота. Вопрос без ответа — ему дело,
  // ответ — «reply:<дело> текст» из чата уведомлений; покупатель один раз слышит
  // «передал продавцу» (дело уже открыто — тишина, продавец ответит; разбор 20.1,
  // 20.2). В Instagram и WhatsApp продавец видит Direct сам: дела не заводим и
  // не вмешиваемся (как v3, золотые диалоги stranger-question-*, awaiting-proof-*).
  [
    "seller_case",
    async (t) => {
      if (t.input.channel !== "telegram" || !t.memory.messageId) return quiet(t.memory);
      // Когда отвечает продавец — из анкеты (как у ИИ-продавца, seller/role.ts):
      // без модели покупатель тоже слышит часы. Читаем до записи дела: упавшее
      // чтение не оставит открытое дело без ответа покупателю.
      const note = (await sellerSettings(t.db, t.input.botId))?.profile.work_hours_note;
      const buyerId = await buyerOf(t.db, t.input);
      const opened = await openCase(t.db, {
        botId: t.input.botId,
        kind: "seller_request",
        dedupeKey: `text:${buyerId}`,
        by: t.input.channel,
        buyerId,
        ...(t.memory.orderId ? { orderId: t.memory.orderId } : {}),
        detail: { reason: "buyer_text", channel: t.input.channel, text: t.text.slice(0, 500) },
      });
      if (!opened.ok || !opened.value.created) return quiet(t.memory);
      // Без модели «вот что нашлось» (разбор 20.2): слова совпали с ключевыми
      // словами или описанием товара — под «передал продавцу» список с кнопками.
      const named = parkedBuyerStep(langKey(t.memory), t.input.shop.name ?? "");
      const said = named || REPLY_TEXTS.handedOff[langKey(t.memory)];
      const handed = note ? `${said} ${note}` : said;
      const found = await wideFound(t.db, t.input.botId, t.text);
      const card = found.length
        ? (() => {
            const list = foundList(t.memory, found);
            return { ...list, text: `${handed}\n\n${list.text}` };
          })()
        : { screen: "catalog" as const, text: handed, buttons: [] };
      // Отдельным сообщением, как ответ на голосовое: карточка, на которой
      // стоит покупатель, остаётся на экране.
      return {
        memory: t.memory,
        delivery: deliverPlan(t.input.channel, card, null),
        silent: false,
      };
    },
  ],
];

/** Кнопки ответа ИИ — нажатия хода магазина: предложение или карточка товара. */
export function agentButtons(shown: readonly ShownButton[]): CardButton[] {
  const out: CardButton[] = [];
  const seen = new Set<string>();
  for (const b of shown) {
    const data = b.offerId ? `offer:${b.offerId}` : b.productId ? `open:${b.productId}` : null;
    if (!data || seen.has(data) || !b.label.trim()) continue;
    seen.add(data);
    out.push({ label: b.label.trim().slice(0, 64), data });
    if (out.length === 6) break;
  }
  return out;
}

/** Ход по словам: первый шаг, который ответил. Последний шаг отвечает всегда. */
export async function textTurn(t: TextTurn): Promise<ShopTurnResult> {
  for (const [, step] of TEXT_STEPS) {
    const r = await step(t);
    if (r) return r;
  }
  return quiet(t.memory);
}
