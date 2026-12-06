import type { ModuleKey } from "@/core/modules/registry";
/**
 * Оформление нажатиями. Язык, страна, оплата, получение, дата и зона — кнопки
 * на той же карточке. Печатает покупатель один раз: адрес и пожелание.
 * Режимов «напишите телефон» здесь нет.
 */

import type { CardButton, CardLang, ShopCard } from "./card";
import { CARD_LANGS } from "./card";
import { BACK, HUMAN } from "./phrases";

export type CheckoutDraft = {
  lang: CardLang | null;
  country: string | null;
  payMethod: string | null;
  fulfillment: "pickup" | "delivery" | null;
  date: string | null;
  zone: string | null;
  address: string | null;
  urgency: "today" | "later" | null;
  slot: "morning" | "day" | "evening" | null;
  /** «Назад» с оплаты: страну показать, даже если она одна. Иначе язык сбрасывается сразу. */
  showCountry?: boolean;
};

export type Choice = { id: string; label: Record<CardLang, string> };

export type CheckoutShop = {
  physical: boolean;
  flowers: boolean;
  countries: Choice[];
  payMethods: Choice[];
  zones: Choice[];
  dates: string[];
  minDate: string;
  /** Способы оплаты по стране (id страны → id способов). Нет записи — все способы. */
  payFor?: Record<string, string[]>;
  /** Какие виды получения включены у магазина. Нет — оба. */
  handover?: ("pickup" | "delivery")[];
  /**
   * Опубликованные юр. документы (модуль legal_docs, страницы витрины): на шаге
   * оплаты покупатель видит, что, оплачивая, принимает оферту и согласие на
   * обработку данных. Нет ссылок — строки нет.
   */
  legal?: { offer?: string | null; privacy?: string | null };
  /** Часовой пояс магазина (IANA). Нет — Алматы, как раньше. */
  timezone?: string;
  /**
   * Модули тарифа (tenant.modules): промокод, «где мой заказ», воронки, рефералы
   * работают только с включённым модулем. Нет — всё включено (тесты хода).
   */
  modules?: Partial<Record<ModuleKey, boolean>>;
};

const CONSENT: Record<
  CardLang,
  { lead: string; offer: string; privacy: string; and: string; end: string }
> = {
  ru: {
    lead: "Оплачивая заказ, вы принимаете",
    offer: "условия оферты",
    privacy: "согласие на обработку персональных данных",
    and: " и ",
    end: ".",
  },
  kk: {
    lead: "Тапсырысты төлей отырып, сіз",
    offer: "оферта шарттарын",
    privacy: "дербес деректерді өңдеуге келісімді",
    and: " және ",
    end: " қабылдайсыз.",
  },
  en: {
    lead: "By paying for the order you accept",
    offer: "the terms of the offer",
    privacy: "the personal data processing consent",
    and: " and ",
    end: ".",
  },
  uz: {
    lead: "Buyurtma uchun to'lab, siz",
    offer: "oferta shartlarini",
    privacy: "shaxsiy ma'lumotlarni qayta ishlashga rozilikni",
    and: " va ",
    end: " qabul qilasiz.",
  },
};

/** Строка согласия со ссылками (текст карточки простой, ссылка — в скобках). Нет документов — null. */
export function consentLine(
  lang: CardLang,
  legal: CheckoutShop["legal"] | undefined,
): string | null {
  const c = CONSENT[lang];
  const parts = [
    legal?.offer ? `${c.offer} (${legal.offer})` : null,
    legal?.privacy ? `${c.privacy} (${legal.privacy})` : null,
  ].filter((x): x is string => Boolean(x));
  if (!parts.length) return null;
  return `${c.lead} ${parts.join(c.and)}${c.end}`;
}

function handoverOf(shop: CheckoutShop): ("pickup" | "delivery")[] {
  const list = shop.handover?.filter((h) => h === "pickup" || h === "delivery") ?? [];
  return list.length ? list : ["pickup", "delivery"];
}

function paysFor(shop: CheckoutShop, country: string | null): Choice[] {
  const allowed = country ? shop.payFor?.[country] : undefined;
  if (!allowed) return shop.payMethods;
  return shop.payMethods.filter((m) => allowed.includes(m.id));
}

/** Один вид получения — шаг «получение» не спрашиваем, ставим его сами. */
function settle(given: CheckoutDraft, shop: CheckoutShop): CheckoutDraft {
  // Страна оплаты одна — не спрашиваем её (золотой диалог v3 sole-country-tg-ru, экзамен 02.12).
  const draft =
    given.lang && !given.country && shop.countries.length === 1 && !given.showCountry
      ? { ...given, country: shop.countries[0]!.id }
      : given;
  if (!shop.physical || !draft.payMethod || draft.fulfillment) return draft;
  const only = handoverOf(shop);
  return only.length === 1 ? { ...draft, fulfillment: only[0]! } : draft;
}

export type CheckoutView = {
  draft: CheckoutDraft;
  card: ShopCard;
  /** Единственное место, где покупатель печатает. */
  needText: boolean;
  /** Шаг языка: язык можно написать словом (words.ts languageWord). */
  needLang: boolean;
  done: boolean;
  handoff: boolean;
};

const LANG_LABEL: Record<CardLang, string> = {
  ru: "Русский",
  kk: "Қазақша",
  en: "English",
  uz: "O‘zbekcha",
};

type Phrase = {
  lang: string;
  country: string;
  pay: string;
  get: string;
  pickup: string;
  delivery: string;
  date: string;
  zone: string;
  address: string;
  urgent: string;
  today: string;
  later: string;
  slot: string;
  morning: string;
  day: string;
  evening: string;
  human: string;
  back: string;
  done: string;
};

const TEXT: Record<CardLang, Phrase> = {
  ru: {
    lang: "Язык",
    country: "Страна",
    pay: "Оплата",
    get: "Получение",
    pickup: "Самовывоз",
    delivery: "Доставка",
    date: "Дата",
    zone: "Зона",
    address: "Напишите адрес и пожелание одним сообщением.",
    urgent: "Когда",
    today: "Сегодня",
    later: "К дате",
    slot: "Время",
    morning: "Утро",
    day: "День",
    evening: "Вечер",
    human: HUMAN.ru,
    back: BACK.ru,
    done: "Дальше к оплате",
  },
  kk: {
    lang: "Тіл",
    country: "Ел",
    pay: "Төлем",
    get: "Алу",
    pickup: "Алып кету",
    delivery: "Жеткізу",
    date: "Күні",
    zone: "Аймақ",
    address: "Мекенжай мен тілекті бір хабарламамен жазыңыз.",
    urgent: "Қашан",
    today: "Бүгін",
    later: "Күнге",
    slot: "Уақыт",
    morning: "Таң",
    day: "Күн",
    evening: "Кеш",
    human: HUMAN.kk,
    back: BACK.kk,
    done: "Төлемге",
  },
  en: {
    lang: "Language",
    country: "Country",
    pay: "Payment",
    get: "Handover",
    pickup: "Pickup",
    delivery: "Delivery",
    date: "Date",
    zone: "Zone",
    address: "Send the address and a note in one message.",
    urgent: "When",
    today: "Today",
    later: "On a date",
    slot: "Time",
    morning: "Morning",
    day: "Day",
    evening: "Evening",
    human: HUMAN.en,
    back: BACK.en,
    done: "Continue to payment",
  },
  uz: {
    lang: "Til",
    country: "Mamlakat",
    pay: "To'lov",
    get: "Olish",
    pickup: "Olib ketish",
    delivery: "Yetkazish",
    date: "Sana",
    zone: "Hudud",
    address: "Manzil va tilakni bitta xabarda yozing.",
    urgent: "Qachon",
    today: "Bugun",
    later: "Sanaga",
    slot: "Vaqt",
    morning: "Ertalab",
    day: "Kun",
    evening: "Kechqurun",
    human: HUMAN.uz,
    back: BACK.uz,
    done: "To'lovga",
  },
};

export function emptyDraft(): CheckoutDraft {
  return {
    lang: null,
    country: null,
    payMethod: null,
    fulfillment: null,
    date: null,
    zone: null,
    address: null,
    urgency: null,
    slot: null,
  };
}

function L(draft: CheckoutDraft) {
  return TEXT[draft.lang ?? "ru"];
}

function stepOf(draft: CheckoutDraft, shop: CheckoutShop): string {
  if (!draft.lang) return "lang";
  if (!draft.country) return "country";
  if (!draft.payMethod) return "pay";
  if (!shop.physical) return "done";
  if (!draft.fulfillment) return "get";
  if (shop.flowers && !draft.urgency) return "urgent";
  if (shop.flowers && draft.urgency === "later" && !draft.slot) return "slot";
  if (!draft.date) return "date";
  if (draft.fulfillment === "delivery" && shop.zones.length > 0 && !draft.zone) return "zone";
  if (draft.fulfillment === "delivery" && !draft.address) return "address";
  return "done";
}

function buttonsOf(step: string, draft: CheckoutDraft, shop: CheckoutShop): CardButton[] {
  const t = L(draft);
  const back: CardButton = { label: t.back, data: "back" };
  const human: CardButton = { label: t.human, data: "human" };
  if (step === "lang") {
    return CARD_LANGS.map((code) => ({ label: LANG_LABEL[code], data: `lang:${code}` }));
  }
  if (step === "country") {
    return [
      ...shop.countries.map((c) => ({
        label: c.label[draft.lang ?? "ru"],
        data: `country:${c.id}`,
      })),
      back,
      human,
    ];
  }
  if (step === "pay") {
    return [
      ...paysFor(shop, draft.country).map((c) => ({
        label: c.label[draft.lang ?? "ru"],
        data: `pay:${c.id}`,
      })),
      back,
      human,
    ];
  }
  if (step === "get") {
    return [...handoverOf(shop).map((h) => ({ label: t[h], data: `get:${h}` })), back];
  }
  if (step === "urgent") {
    return [
      { label: t.today, data: "urgent:today" },
      { label: t.later, data: "urgent:later" },
      back,
    ];
  }
  if (step === "slot") {
    return [
      { label: t.morning, data: "slot:morning" },
      { label: t.day, data: "slot:day" },
      { label: t.evening, data: "slot:evening" },
      back,
    ];
  }
  if (step === "date") {
    const dates = shop.dates.filter((d) => d >= shop.minDate);
    return [...dates.map((d) => ({ label: d, data: `date:${d}` })), back];
  }
  if (step === "zone") {
    return [
      ...shop.zones.map((z) => ({ label: z.label[draft.lang ?? "ru"], data: `zone:${z.id}` })),
      back,
    ];
  }
  return [back, human];
}

function stepText(step: string, draft: CheckoutDraft, shop: CheckoutShop): string {
  const head = L(draft)[step as keyof Phrase] ?? step;
  if (step !== "pay") return head;
  const consent = consentLine(draft.lang ?? "ru", shop.legal);
  return consent ? `${head}\n\n${consent}` : head;
}

export function checkoutView(given: CheckoutDraft, shop: CheckoutShop): CheckoutView {
  const draft = settle(given, shop);
  const step = stepOf(draft, shop);
  const t = L(draft);
  const done = step === "done";
  return {
    draft,
    needText: step === "address",
    needLang: step === "lang",
    done,
    handoff: false,
    card: {
      screen: "checkout",
      text: done ? t.done : stepText(step, draft, shop),
      buttons: done ? [{ label: t.done, data: "done" }] : buttonsOf(step, draft, shop),
    },
  };
}

function clearLast(given: CheckoutDraft, shop: CheckoutShop): CheckoutDraft {
  const draft = settle(given, shop);
  const step = stepOf(draft, shop);
  const next = { ...draft };
  const single = handoverOf(shop).length === 1;
  if (step === "country") {
    next.lang = null;
    next.showCountry = false;
  } else if (step === "pay") {
    // Одна страна не спрашивалась. «Назад» показывает её, язык остаётся.
    next.country = null;
    if (shop.countries.length === 1) next.showCountry = true;
  } else if (step === "get" || (step === "done" && !shop.physical)) next.payMethod = null;
  else if (step === "urgent") {
    next.fulfillment = null;
    if (single) next.payMethod = null;
  } else if (step === "slot") next.urgency = null;
  else if (step === "date") {
    if (shop.flowers && draft.urgency === "later") next.slot = null;
    else if (shop.flowers) next.urgency = null;
    else {
      next.fulfillment = null;
      if (single) next.payMethod = null;
    }
  } else if (step === "zone") {
    next.date = null;
    if (shop.flowers && draft.urgency === "today") next.urgency = null;
  } else if (step === "address") {
    if (shop.zones.length > 0) next.zone = null;
    else if (shop.flowers && draft.urgency === "today") {
      next.date = null;
      next.urgency = null;
    } else next.date = null;
  } else if (step === "done" && draft.fulfillment === "delivery") next.address = null;
  else if (step === "done") {
    next.date = null;
    if (shop.flowers && draft.urgency === "today") next.urgency = null;
  }
  return next;
}

export function pressCheckout(
  draft: CheckoutDraft,
  data: string,
  shop: CheckoutShop,
): CheckoutView {
  if (data === "human") {
    const view = checkoutView(draft, shop);
    return { ...view, handoff: true };
  }
  if (data === "back") return checkoutView(clearLast(draft, shop), shop);
  const next = settle(draft, shop);
  if (data.startsWith("lang:") && (CARD_LANGS as readonly string[]).includes(data.slice(5))) {
    next.lang = data.slice(5) as CardLang;
  } else if (data.startsWith("country:") && shop.countries.some((c) => c.id === data.slice(8))) {
    next.country = data.slice(8);
  } else if (
    data.startsWith("pay:") &&
    paysFor(shop, next.country).some((c) => c.id === data.slice(4))
  ) {
    next.payMethod = data.slice(4);
  } else if (
    (data === "get:pickup" || data === "get:delivery") &&
    handoverOf(shop).includes(data.slice(4) as "pickup" | "delivery")
  ) {
    next.fulfillment = data.slice(4) as "pickup" | "delivery";
  } else if (data === "urgent:today" || data === "urgent:later") {
    next.urgency = data.slice(7) as "today" | "later";
    // «Сегодня» — день магазина, даже если его нет в списке рабочих дат.
    if (next.urgency === "today") {
      next.date = shop.minDate;
      next.slot = null;
    } else next.date = null;
  } else if (data === "slot:morning" || data === "slot:day" || data === "slot:evening") {
    next.slot = data.slice(5) as CheckoutDraft["slot"];
  } else if (data.startsWith("date:")) {
    const date = data.slice(5);
    if (date >= shop.minDate && shop.dates.includes(date)) next.date = date;
  } else if (data.startsWith("zone:") && shop.zones.some((z) => z.id === data.slice(5))) {
    next.zone = data.slice(5);
  }
  return checkoutView(next, shop);
}

/** Текст принимается только на шаге адреса. Остальное остаётся на кнопках. */
export function typeCheckout(draft: CheckoutDraft, text: string, shop: CheckoutShop): CheckoutView {
  const view = checkoutView(draft, shop);
  const trimmed = text.trim();
  if (!view.needText || !trimmed) return view;
  return checkoutView({ ...draft, address: trimmed }, shop);
}
