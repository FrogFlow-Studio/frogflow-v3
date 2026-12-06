/**
 * Карточка магазина в чате. Один экран — одно сообщение: фото, цена, кнопки.
 * Telegram правит это сообщение. Instagram и WhatsApp правку не умеют:
 * там уходит новое, и кнопок не больше трёх. Голос и реакция заказ не создают.
 */

import type { PromoRefusal } from "../core/promo";
import { trackingLines, type Tracking } from "../core/tracking";

export const CARD_LANGS = ["ru", "kk", "en", "uz"] as const;
export type CardLang = (typeof CARD_LANGS)[number];

export const CARD_CHANNELS = ["telegram", "instagram", "whatsapp"] as const;
export type CardChannel = (typeof CARD_CHANNELS)[number];

export type CardButton = {
  label: string;
  data: string;
  webAppUrl?: string;
  /** Обычная ссылка (оплата шлюзом): Telegram открывает её, Direct — кнопкой-ссылкой. */
  url?: string;
};

export type ShopCard = {
  screen: "catalog" | "product" | "cart" | "order" | "checkout" | "lesson";
  text: string;
  photoUrl?: string;
  buttons: CardButton[];
};

export type Delivery =
  { op: "send"; card: ShopCard } | { op: "edit"; messageId: string; card: ShopCard };

type L = Record<CardLang, string>;

const BUY: L = { ru: "Купить", kk: "Сатып алу", en: "Buy", uz: "Sotib olish" };
const BACK: L = { ru: "Назад", kk: "Артқа", en: "Back", uz: "Orqaga" };
const OPEN: L = { ru: "Открыть", kk: "Ашу", en: "Open", uz: "Ochish" };
const TOTAL: L = { ru: "Итого", kk: "Барлығы", en: "Total", uz: "Jami" };
const MANY: L = {
  ru: "Несколько товаров — напишите номера через запятую: 1, 3",
  kk: "Бірнеше тауар — нөмірлерін үтір арқылы жазыңыз: 1, 3",
  en: "Several items — write their numbers separated by commas: 1, 3",
  uz: "Bir nechta mahsulot — raqamlarini vergul bilan yozing: 1, 3",
};
const NEXT: L = { ru: "Дальше", kk: "Келесі", en: "Next", uz: "Keyingi" };
const PREV: L = { ru: "Назад", kk: "Артқа", en: "Back", uz: "Orqaga" };
const HUMAN: L = { ru: "Человек", kk: "Адам", en: "Person", uz: "Odam" };
const VOICE: L = {
  ru: "Голос заказ не оформляет. Нажмите кнопку или напишите адрес.",
  kk: "Дауыс тапсырыс жасамайды. Батырманы басыңыз немесе мекенжай жазыңыз.",
  en: "A voice note does not place an order. Press a button or write the address.",
  uz: "Ovozli xabar buyurtma qilmaydi. Tugmani bosing yoki manzil yozing.",
};
const CART: L = { ru: "Корзина", kk: "Себет", en: "Cart", uz: "Savat" };
const CANCEL: L = {
  ru: "Отменить заказ",
  kk: "Тапсырысты болдырмау",
  en: "Cancel order",
  uz: "Buyurtmani bekor qilish",
};
const CANCELLED: L = {
  ru: "Заказ отменён",
  kk: "Тапсырыс болдырылмады",
  en: "Order cancelled",
  uz: "Buyurtma bekor qilindi",
};

const RECEIPT: L = {
  ru: "Я оплатил — прислать чек",
  kk: "Мен төледім — чек жіберу",
  en: "I paid — send receipt",
  uz: "To'ladim — chek yuborish",
};
const PAY_NOW: L = { ru: "Оплатить", kk: "Төлеу", en: "Pay", uz: "To'lash" };
const DETAILS: L = {
  ru: "Реквизиты для перевода",
  kk: "Аударым деректемелері",
  en: "Transfer details",
  uz: "O'tkazma rekvizitlari",
};
const SEND_PHOTO: L = {
  ru: "Пришлите фото или скриншот чека сюда, в этот чат.",
  kk: "Чектің фотосын немесе скриншотын осы чатқа жіберіңіз.",
  en: "Send a photo or screenshot of the receipt here, in this chat.",
  uz: "Chek rasmini yoki skrinshotini shu chatga yuboring.",
};
const CHECKING: L = {
  ru: "Чек у продавца на проверке. Напишем, как только он решит.",
  kk: "Чек сатушыда тексерілуде. Шешім шыққанда жазамыз.",
  en: "The seller is checking your receipt. We'll write as soon as they decide.",
  uz: "Chek sotuvchida tekshirilmoqda. Qaror chiqishi bilan yozamiz.",
};
const REJECTED: L = {
  ru: "Чек не принят",
  kk: "Чек қабылданбады",
  en: "Receipt not accepted",
  uz: "Chek qabul qilinmadi",
};
const PROMO_BTN: L = { ru: "Промокод", kk: "Промокод", en: "Promo code", uz: "Promokod" };
const PROMO_ASK: L = {
  ru: "Напишите промокод одним сообщением.",
  kk: "Промокодты бір хабарламамен жазыңыз.",
  en: "Type the promo code in one message.",
  uz: "Promokodni bitta xabarda yozing.",
};
const PROMO_LINE: L = { ru: "Промокод", kk: "Промокод", en: "Promo code", uz: "Promokod" };
const PROMO_REFUSED: Record<PromoRefusal, L> = {
  not_found: {
    ru: "Такого промокода нет.",
    kk: "Мұндай промокод жоқ.",
    en: "There is no such promo code.",
    uz: "Bunday promokod yo'q.",
  },
  expired: {
    ru: "Срок промокода закончился.",
    kk: "Промокодтың мерзімі аяқталды.",
    en: "This promo code has expired.",
    uz: "Promokod muddati tugagan.",
  },
  exhausted: {
    ru: "Промокод уже использован максимальное число раз.",
    kk: "Промокод ең көп рет қолданылып қойған.",
    en: "This promo code has reached its usage limit.",
    uz: "Promokod eng ko'p marta ishlatib bo'lingan.",
  },
  used: {
    ru: "Вы уже использовали этот промокод.",
    kk: "Сіз бұл промокодты қолданып қойғансыз.",
    en: "You have already used this promo code.",
    uz: "Siz bu promokodni allaqachon ishlatgansiz.",
  },
  currency: {
    ru: "Промокод не подходит к валюте заказа.",
    kk: "Промокод тапсырыс валютасына сәйкес келмейді.",
    en: "This promo code doesn't match the order currency.",
    uz: "Promokod buyurtma valyutasiga mos emas.",
  },
  already: {
    ru: "К заказу уже применён промокод.",
    kk: "Тапсырысқа промокод қолданылып қойған.",
    en: "A promo code is already applied to this order.",
    uz: "Buyurtmaga promokod allaqachon qo'llangan.",
  },
  locked: {
    ru: "Промокод можно ввести только до оплаты.",
    kk: "Промокодты тек төлемге дейін енгізуге болады.",
    en: "A promo code can only be entered before payment.",
    uz: "Promokodni faqat to'lovdan oldin kiritish mumkin.",
  },
  zero: {
    ru: "Промокод не даёт скидки на этот заказ.",
    kk: "Промокод бұл тапсырысқа жеңілдік бермейді.",
    en: "This promo code gives no discount on this order.",
    uz: "Promokod bu buyurtmaga chegirma bermaydi.",
  },
};

/** Промокод на карточке заказа (047): какой стоит, можно ли ввести, ждём ли код, почему отказ. */
export type OrderPromoView = {
  code: string | null;
  discountMinor: number;
  can: boolean;
  ask?: boolean;
  refused?: PromoRefusal;
};

const LINK_FAILED: L = {
  ru: "Ссылку на оплату сейчас выдать не получилось. Нажмите «Человек» — продавец поможет.",
  kk: "Төлем сілтемесін қазір беру мүмкін болмады. «Адам» батырмасын басыңыз — сатушы көмектеседі.",
  en: "Couldn't get a payment link right now. Press «Person» and the seller will help.",
  uz: "Hozir to'lov havolasini berib bo'lmadi. «Odam» tugmasini bosing — sotuvchi yordam beradi.",
};

const PAID: L = { ru: "Оплачено", kk: "Төленді", en: "Paid", uz: "To'landi" };
const DEPOSIT: L = { ru: "Задаток", kk: "Алдын ала төлем", en: "Deposit", uz: "Oldindan to'lov" };
const UNPAID: L = { ru: "Не оплачено", kk: "Төленбеген", en: "Unpaid", uz: "To'lanmagan" };
const OVER: L = { ru: "Переплата", kk: "Артық төлем", en: "Overpaid", uz: "Ortiqcha to'lov" };
const DUE: L = {
  ru: "Осталось оплатить",
  kk: "Төлеуге қалды",
  en: "Left to pay",
  uz: "To'lash qoldi",
};
const OTHER: L = {
  ru: "Пришло в другой валюте",
  kk: "Басқа валютада келді",
  en: "Arrived in another currency",
  uz: "Boshqa valyutada keldi",
};

const STEP: Record<string, L> = {
  accepted: { ru: "Принят", kk: "Қабылданды", en: "Accepted", uz: "Qabul qilindi" },
  working: { ru: "В работе", kk: "Жұмыста", en: "In progress", uz: "Ishlanmoqda" },
  ready: { ru: "Готов", kk: "Дайын", en: "Ready", uz: "Tayyor" },
  handed: { ru: "Передан", kk: "Тапсырылды", en: "Handed over", uz: "Topshirildi" },
};

const LESSON: L = {
  ru: "Урок открыт",
  kk: "Сабақ ашылды",
  en: "Lesson is open",
  uz: "Dars ochildi",
};

function langOf(lang: string): CardLang {
  return (CARD_LANGS as readonly string[]).includes(lang) ? (lang as CardLang) : "ru";
}

function money(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export function moneyWord(state: "unpaid" | "partial" | "paid" | "overpaid", lang: string): string {
  const l = langOf(lang);
  if (state === "paid") return PAID[l];
  if (state === "overpaid") return OVER[l];
  if (state === "partial") return DEPOSIT[l];
  return UNPAID[l];
}

/** Кнопок в Direct не больше трёх. «Купить» и «Назад» важнее «Открыть». */
export function fitButtons(channel: CardChannel, buttons: CardButton[]): CardButton[] {
  if (channel === "telegram") return buttons;
  const rest = buttons.filter((b) => !b.webAppUrl);
  // Шаг языка: русский, казахский, узбекский кнопками, английский — словом (words.ts).
  if (rest.length > 3 && rest.every((b) => b.data.startsWith("lang:")))
    return ["lang:ru", "lang:kk", "lang:uz", "lang:en"]
      .map((d) => rest.find((b) => b.data === d))
      .filter((b): b is CardButton => b !== undefined)
      .slice(0, 3);
  // Оплата важнее всего остального на карточке заказа.
  const buy = rest.find(
    (b) =>
      b.data.startsWith("offer:") ||
      b.url ||
      b.data === "paynow" ||
      b.data.startsWith("paynow:") ||
      b.data === "receipt",
  );
  const back = rest.find((b) => b.data === "back" || b.data.startsWith("nav:"));
  const picked: CardButton[] = [];
  if (buy) picked.push(buy);
  if (back && back !== buy) picked.push(back);
  for (const b of rest) {
    if (picked.length >= 3) break;
    if (!picked.includes(b)) picked.push(b);
  }
  return picked.slice(0, 3);
}

export function deliverPlan(
  channel: CardChannel,
  card: ShopCard,
  heldMessageId: string | null,
): Delivery {
  const fitted = { ...card, buttons: fitButtons(channel, card.buttons) };
  // Telegram правит любую карточку. Instagram и WhatsApp правят только карточку
  // статуса и только если в ответе канала был id; иначе — новое сообщение.
  if (heldMessageId && (channel === "telegram" || card.screen === "order"))
    return { op: "edit", messageId: heldMessageId, card: fitted };
  return { op: "send", card: fitted };
}

/** Правку канал отверг — тогда новое сообщение. Обрыв вторым сообщением не закрываем. */
export function afterEdit(outcome: "sent" | "failed" | "unknown"): "keep" | "send_new" {
  return outcome === "failed" ? "send_new" : "keep";
}

const WITH_IT: L = {
  ru: "С этим берут",
  kk: "Мұнымен бірге алады",
  en: "Often bought with it",
  uz: "Bu bilan birga olishadi",
};

export function productCard(input: {
  title: string;
  totalMinor: number;
  currency: string;
  offerId: string;
  lang?: string;
  photoUrl?: string;
  productId?: string;
  shopBase?: string;
  /** «С этим берут» (064): до 3 товаров строкой и кнопками «+ товар». */
  related?: { id: string; title: string }[];
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  const related = (input.related ?? []).slice(0, 3);
  const open =
    input.shopBase && input.productId
      ? {
          label: OPEN[l],
          data: `offer:${input.offerId}`,
          webAppUrl: `${input.shopBase.replace(/\/$/, "")}/p/${input.productId}?offer=${input.offerId}`,
        }
      : null;
  return {
    screen: "product",
    text: [
      input.title,
      money(input.totalMinor, input.currency),
      ...(related.length ? ["", `${WITH_IT[l]}: ${related.map((r) => r.title).join(", ")}`] : []),
    ].join("\n"),
    ...(input.photoUrl ? { photoUrl: input.photoUrl } : {}),
    buttons: [
      { label: BUY[l], data: `offer:${input.offerId}` },
      { label: BACK[l], data: "back" },
      ...related.map((r) => ({ label: `+ ${r.title}`, data: `open:${r.id}` })),
      ...(open ? [open] : []),
    ],
  };
}

export type CatalogItem = { id: string; title: string };

export function catalogCard(input: {
  items: CatalogItem[];
  page: number;
  lang?: string;
  /** Подсказка «напишите номера»: номера совпадают с каталогом магазина; у выдачи поиска — нет. */
  many?: boolean;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  const page = Math.max(0, input.page);
  const item = input.items[page];
  const buttons: CardButton[] = [];
  if (page > 0) buttons.push({ label: PREV[l], data: `nav:${page - 1}` });
  if (item) buttons.push({ label: item.title, data: `open:${item.id}` });
  if (page + 1 < input.items.length) buttons.push({ label: NEXT[l], data: `nav:${page + 1}` });
  const title = item ? item.title : "—";
  const lines = [`${page + 1}/${Math.max(input.items.length, 1)}`, title];
  // Номер в каталоге — тот, что покупатель пишет для корзины («1, 3»).
  if (input.items.length > 1 && input.many !== false) lines.push("", MANY[l]);
  return { screen: "catalog", text: lines.join("\n"), buttons };
}

const FOUND: L = { ru: "Нашлось:", kk: "Табылды:", en: "Found:", uz: "Topildi:" };

/**
 * Выдача поиска или метки «#кпп»: все найденные списком с номерами и кнопка на
 * каждый. Листать здесь нечего: «Далее» каталога листает весь каталог, а не выдачу.
 */
export function foundCard(input: { items: CatalogItem[]; lang?: string }): ShopCard {
  const l = langOf(input.lang ?? "ru");
  return {
    screen: "catalog",
    text: [FOUND[l], ...input.items.map((it, i) => `${i + 1}. ${it.title}`)].join("\n"),
    buttons: input.items.map((it) => ({ label: it.title, data: `open:${it.id}` })),
  };
}

/** Строка «что покупаем»: товар(ы) и сумма — над первым шагом оформления. */
export function offerHeadLine(titles: string[], totalMinor: number, currency: string): string {
  return `${titles.join(", ")} — ${money(totalMinor, currency)}`;
}

/** Корзина из нескольких товаров одним предложением: строки, итог, «Купить». */
export function cartCard(input: {
  items: { title: string; amountMinor: number }[];
  totalMinor: number;
  currency: string;
  offerId: string;
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  return {
    screen: "product",
    text: [
      ...input.items.map(
        (i, n) => `${n + 1}. ${i.title} — ${money(i.amountMinor, input.currency)}`,
      ),
      `${TOTAL[l]}: ${money(input.totalMinor, input.currency)}`,
    ].join("\n"),
    buttons: [
      { label: BUY[l], data: `offer:${input.offerId}` },
      { label: BACK[l], data: "back" },
    ],
  };
}

export type OrderPay = {
  kind: string | null;
  details: string | null;
  receipt: { status: "waiting" | "accepted" | "rejected"; reason: string | null } | null;
  /** Покупатель нажал «Я оплатил»: просим фото чека. */
  askReceipt?: boolean;
  /** Ссылка шлюза; null — выдать не получилось; нет поля — ещё не просили. */
  link?: string | null;
};

export function orderCard(input: {
  no: number;
  state: "unpaid" | "partial" | "paid" | "overpaid";
  paidMinor: number;
  dueMinor: number;
  totalMinor?: number;
  currency: string;
  others?: { currency: string; amountMinor: number }[];
  step?: string | null;
  /** Последний трек-номер посылки (044). */
  tracking?: Tracking | null;
  lang?: string;
  /** Открыт, денег нет, чек не ждёт проверки: покупатель может отменить сам. */
  cancellable?: boolean;
  cancelled?: boolean;
  /** Оплата из карточки: способ, реквизиты, последний чек, ссылка шлюза. */
  pay?: OrderPay;
  promo?: OrderPromoView;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  const lines = [
    `№${input.no}`,
    ...(input.cancelled ? [CANCELLED[l]] : []),
    `${moneyWord(input.state, l)}: ${money(input.paidMinor, input.currency)}`,
  ];
  if (input.dueMinor > 0) lines.push(`${DUE[l]}: ${money(input.dueMinor, input.currency)}`);
  if (
    input.state === "overpaid" &&
    input.totalMinor != null &&
    input.paidMinor > input.totalMinor
  ) {
    lines.push(`${OVER[l]}: ${money(input.paidMinor - input.totalMinor, input.currency)}`);
  }
  for (const o of input.others ?? []) {
    if (o.currency !== input.currency && o.amountMinor > 0)
      lines.push(`${OTHER[l]}: ${money(o.amountMinor, o.currency)}`);
  }
  const promo = input.promo;
  if (promo?.code && promo.discountMinor > 0)
    lines.push(`${PROMO_LINE[l]} ${promo.code}: −${money(promo.discountMinor, input.currency)}`);
  if (promo?.refused) lines.push(PROMO_REFUSED[promo.refused][l]);
  const promoOpen = Boolean(promo?.can && !input.cancelled && input.dueMinor > 0);
  if (promoOpen && promo?.ask) lines.push(PROMO_ASK[l]);
  const step = input.step ? STEP[input.step] : undefined;
  if (step) lines.push(step[l]);
  if (input.tracking) lines.push(...trackingLines(l, input.tracking));
  const payButtons: CardButton[] = [];
  const pay = input.pay;
  if (pay?.kind && !input.cancelled && input.dueMinor > 0) {
    if (pay.kind === "transfer") {
      const waiting = pay.receipt?.status === "waiting";
      if (pay.details) lines.push("", `${DETAILS[l]}:`, pay.details);
      if (pay.receipt?.status === "rejected")
        lines.push("", pay.receipt.reason ? `${REJECTED[l]}: ${pay.receipt.reason}` : REJECTED[l]);
      if (waiting) lines.push("", CHECKING[l]);
      else if (pay.askReceipt) lines.push("", SEND_PHOTO[l]);
      else payButtons.push({ label: RECEIPT[l], data: "receipt" });
    } else if (pay.link) {
      payButtons.push({ label: PAY_NOW[l], data: "paynow", url: pay.link });
    } else if (pay.link === null) {
      lines.push("", LINK_FAILED[l]);
    } else {
      payButtons.push({ label: PAY_NOW[l], data: "paynow" });
    }
  }
  return {
    screen: "order",
    text: lines.join("\n"),
    buttons: [
      ...payButtons,
      ...(input.cancellable ? [{ label: CANCEL[l], data: "cancel" }] : []),
      ...(promoOpen && !promo?.ask ? [{ label: PROMO_BTN[l], data: "promo" }] : []),
      { label: CART[l], data: "cart" },
      { label: BACK[l], data: "back" },
      { label: HUMAN[l], data: "human" },
    ],
  };
}

export function lessonCard(input: { title: string; lessonId: string; lang?: string }): ShopCard {
  const l = langOf(input.lang ?? "ru");
  return {
    screen: "lesson",
    text: `${LESSON[l]}\n${input.title}`,
    buttons: [{ label: OPEN[l], data: `lesson:${input.lessonId}` }],
  };
}

/** Голосовое без модели просит кнопку. Заказа в ответе нет. */
export function voiceCard(lang?: string): ShopCard {
  return { screen: "catalog", text: VOICE[langOf(lang ?? "ru")], buttons: [] };
}

const GW: Record<"entered" | "already" | "closed" | "blocked" | "not_found", L> = {
  entered: {
    ru: "Вы участвуете в розыгрыше «{title}». Приз: {prize}. Итоги — после {date}, победителю придёт сообщение здесь.",
    kk: "Сіз «{title}» ұтыс ойынына қатысып жатырсыз. Жүлде: {prize}. Қорытынды — {date} кейін, жеңімпазға осында хабарлама келеді.",
    en: "You're in the giveaway “{title}”. Prize: {prize}. Results after {date}; the winner will get a message here.",
    uz: "Siz «{title}» o'yinida qatnashyapsiz. Sovg'a: {prize}. Natijalar {date} dan keyin, g'olibga shu yerda xabar keladi.",
  },
  already: {
    ru: "Вы уже участвуете в розыгрыше «{title}». Итоги — после {date}.",
    kk: "Сіз «{title}» ұтыс ойынына қатысып жатырсыз. Қорытынды — {date} кейін.",
    en: "You're already in the giveaway “{title}”. Results after {date}.",
    uz: "Siz «{title}» o'yinida allaqachon qatnashyapsiz. Natijalar {date} dan keyin.",
  },
  closed: {
    ru: "Приём участников в розыгрыше «{title}» закрыт.",
    kk: "«{title}» ұтыс ойынына қатысушыларды қабылдау жабық.",
    en: "Entries for the giveaway “{title}” are closed.",
    uz: "«{title}» o'yiniga qatnashchilarni qabul qilish yopilgan.",
  },
  blocked: {
    ru: "Участие в этом розыгрыше вам недоступно.",
    kk: "Бұл ұтыс ойынына қатысу сізге қолжетімсіз.",
    en: "You can't enter this giveaway.",
    uz: "Bu o'yinda qatnashish siz uchun mavjud emas.",
  },
  not_found: {
    ru: "Такого розыгрыша нет. Проверьте ссылку.",
    kk: "Мұндай ұтыс ойыны жоқ. Сілтемені тексеріңіз.",
    en: "There's no such giveaway. Check the link.",
    uz: "Bunday o'yin yo'q. Havolani tekshiring.",
  },
};
const GW_TERMS: L = { ru: "Условия", kk: "Шарттар", en: "Conditions", uz: "Shartlar" };
const GW_LOCALE: L = { ru: "ru-RU", kk: "kk-KZ", en: "en-GB", uz: "uz-UZ" };

/** Ответ на ссылку розыгрыша (t.me/<бот>?start=gw_<id>), 092. */
export function giveawayCard(input: {
  outcome: keyof typeof GW;
  title?: string;
  prize?: string;
  conditions?: string;
  endsAt?: string;
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  const date = input.endsAt ? new Date(input.endsAt).toLocaleDateString(GW_LOCALE[l]) : "";
  let text = GW[input.outcome][l]
    .replace("{title}", input.title ?? "")
    .replace("{prize}", input.prize ?? "")
    .replace("{date}", date);
  if (input.outcome === "entered" && input.conditions)
    text += `\n\n${GW_TERMS[l]}: ${input.conditions}`;
  return { screen: "catalog", text, buttons: [] };
}
