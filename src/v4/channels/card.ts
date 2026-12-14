/**
 * Карточка магазина в чате. Один экран — одно сообщение: фото, цена, кнопки.
 * Telegram правит это сообщение. Instagram и WhatsApp правку не умеют:
 * там уходит новое, и кнопок не больше трёх. Голос и реакция заказ не создают.
 */

import type { PromoRefusal } from "../core/promo";
import { trackingLines, type Tracking } from "../core/tracking";
import {
  BACK,
  BASKET,
  BUY,
  CARD_TEXTS,
  CATALOG,
  DEPOSIT,
  HUMAN,
  OPEN,
  PAID,
  UNPAID,
  WORD_TEXTS,
} from "./buyer-texts";

const {
  TOTAL,
  MANY,
  NEXT,
  CATS_HEAD,
  CATS_REST,
  CATS_UP,
  VOICE,
  CANCEL,
  CANCELLED,
  RECEIPT,
  PAY_NOW,
  DETAILS,
  SEND_PHOTO,
  CHECKING,
  PROOF_ETA,
  PROOF_SELLER,
  REJECTED,
  PROMO_BTN,
  PROMO_ASK,
  PROMO_LINE,
  POINTS_LINE,
  POINTS_BALANCE,
  POINTS_BTN,
  ALL_LANGS_BTN,
  ALL_LANGS_OFF_BTN,
  ALL_LANGS_LINE,
  PROMO_REFUSED,
  LINK_FAILED,
  OVER,
  DUE,
  PAY_NOW_PART,
  ON_RECEIPT,
  OTHER,
  STEP,
  WITH_IT,
  IN_BUNDLE,
  RATING,
  PREORDER,
  PREORDER_NO_DATE,
  SOLD_OUT,
  FOUND,
  GW,
  GW_TERMS,
  GW_LOCALE,
  CHOOSE_VARIANT,
} = CARD_TEXTS;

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
  screen: "catalog" | "product" | "cart" | "order" | "checkout" | "lesson" | "quiz";
  text: string;
  photoUrl?: string;
  buttons: CardButton[];
  /** Видео-кружок товара (139): Telegram шлёт его под карточкой, один раз на показ товара. */
  videoNote?: CardVideoNote;
};

export type CardVideoNote = { productId: string; path: string; fileId: string | null };

export type Delivery =
  { op: "send"; card: ShopCard } | { op: "edit"; messageId: string; card: ShopCard };

/** Промокод на карточке заказа (047): какой стоит, можно ли ввести, ждём ли код, почему отказ. */
/** Баллы на карточке заказа (121): уже списано, баланс и сколько можно списать. */
export type OrderPointsView = {
  balance: number;
  used: number;
  usedMinor: number;
  canPoints: number;
  canMinor: number;
};

/** «Все языки» на карточке заказа (165): выбрано ли, языки, доплата, можно ли нажать. */
export type OrderAllLangsView = {
  on: boolean;
  langs: string[];
  extraMinor: number;
  can: boolean;
};

export type OrderPromoView = {
  code: string | null;
  discountMinor: number;
  can: boolean;
  ask?: boolean;
  refused?: PromoRefusal;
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
      b.data === "receipt" ||
      b.data.startsWith("receipt:"),
  );
  // Страница каталога (9.8): листать важнее, товар выбирают номером.
  const navs = rest.filter((b) => b.data.startsWith("nav:"));
  if (navs.length && rest.length > 3)
    return [...navs, ...rest.filter((b) => !navs.includes(b))].slice(0, 3);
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
  /**
   * Склад (106): нет остатка — предзаказ с датой отправки (или «уточним»), а без
   * предзаказа — «нет в наличии» и без «Купить».
   */
  stock?: { soldOut: boolean; preorder: { from: string | null } | null };
  /** Товар-набор (122): из чего состоит, «название ×штук». */
  parts?: { title: string; qty: number }[];
  /** Оценки покупателей (124): средняя и сколько. */
  rating?: { avg: number; count: number };
  /** Ограниченное предложение (132): готовая строка «🔥 Акция −20% до …». */
  sale?: string;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  const parts = input.parts ?? [];
  const pre = input.stock?.soldOut ? input.stock.preorder : null;
  const soldOut = Boolean(input.stock?.soldOut && !pre);
  const stockLine = pre
    ? pre.from
      ? PREORDER[l].replace("{date}", pre.from.split("-").reverse().join("."))
      : PREORDER_NO_DATE[l]
    : soldOut
      ? SOLD_OUT[l]
      : null;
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
      ...(input.sale ? [input.sale] : []),
      ...(input.rating && input.rating.count > 0
        ? [
            `★ ${RATING[l]
              .replace("{avg}", input.rating.avg.toFixed(1).replace(".", l === "en" ? "." : ","))
              .replace("{count}", String(input.rating.count))}`,
          ]
        : []),
      ...(parts.length
        ? [
            `${IN_BUNDLE[l]}: ${parts.map((p) => (p.qty > 1 ? `${p.title} ×${p.qty}` : p.title)).join(", ")}`,
          ]
        : []),
      ...(stockLine ? [stockLine] : []),
      ...(related.length ? ["", `${WITH_IT[l]}: ${related.map((r) => r.title).join(", ")}`] : []),
    ].join("\n"),
    ...(input.photoUrl ? { photoUrl: input.photoUrl } : {}),
    buttons: [
      ...(soldOut ? [] : [{ label: BUY[l], data: `offer:${input.offerId}` }]),
      { label: BACK[l], data: "back" },
      ...related.map((r) => ({ label: `+ ${r.title}`, data: `open:${r.id}` })),
      ...(open && !soldOut ? [open] : []),
    ],
  };
}

/** no — номер товара во всём каталоге (153): в разделе «3» значит тот же товар, что и в общем списке. */
export type CatalogItem = { id: string; title: string; no?: number };

/** Названий на странице каталога (9.8): список текстом, кнопка на каждое. */
export const CATALOG_PAGE = 6;

/** Сколько страниц у каталога из n товаров (пустой — одна). */
export function catalogPages(n: number): number {
  return Math.max(1, Math.ceil(n / CATALOG_PAGE));
}

/**
 * Каталог страницей (9.8): до CATALOG_PAGE названий с номерами и кнопка на каждое.
 * Номер — место товара во всём каталоге, тот же, что покупатель пишет для
 * корзины («1, 3») и в Direct (одна функция «что значит номер», 9.7). В Direct
 * трёх кнопок хватает на «назад/дальше» — товар выбирают номером.
 */
export function catalogCard(input: {
  items: CatalogItem[];
  page: number;
  lang?: string;
  /** Подсказка «напишите номера»: номера совпадают с каталогом магазина; у выдачи поиска — нет. */
  many?: boolean;
  /** Товаров в общей корзине (115): кнопка «Корзина (N)». */
  basket?: number;
  /** Квиз-подбор (126): кнопка «Подобрать товар». */
  quiz?: boolean;
  /** Разделы на этом уровне (153): кнопки над товарами, только на первой странице. */
  cats?: Array<{ id: string; name: string }>;
  /** Название раздела над списком. */
  head?: string;
  /** Куда ведёт «⬅️ Разделы» (cat:<id> или cat:root); нет — кнопки нет. */
  up?: string;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  const pages = catalogPages(input.items.length);
  const page = Math.min(Math.max(0, input.page), pages - 1);
  const from = page * CATALOG_PAGE;
  const onPage = input.items.slice(from, from + CATALOG_PAGE);
  const no = (it: CatalogItem, i: number) => it.no ?? from + i + 1;
  const cats = page === 0 ? (input.cats ?? []) : [];
  const buttons: CardButton[] = [
    ...cats.map((c) => ({ label: `📁 ${c.name}`, data: `cat:${c.id}` })),
    ...onPage.map((it, i) => ({ label: `${no(it, i)}. ${it.title}`, data: `open:${it.id}` })),
  ];
  if (page > 0) buttons.push({ label: BACK[l], data: `nav:${page - 1}` });
  if (page + 1 < pages) buttons.push({ label: NEXT[l], data: `nav:${page + 1}` });
  if (input.up) buttons.push({ label: CATS_UP[l], data: input.up });
  if (input.basket && input.basket > 0)
    buttons.push({ label: `${BASKET[l]} (${input.basket})`, data: "basket" });
  if (input.quiz) buttons.push({ label: WORD_TEXTS.QUIZ_BTN[l], data: "quiz" });
  const lines = [
    ...(input.head ? [input.head] : []),
    ...(cats.length ? [CATS_HEAD[l], ...cats.map((c) => `📁 ${c.name}`), ""] : []),
    ...(onPage.length || !cats.length ? [`${page + 1}/${pages}`] : []),
    ...(onPage.length
      ? onPage.map((it, i) => `${no(it, i)}. ${it.title}`)
      : cats.length
        ? []
        : ["—"]),
  ];
  if (input.items.length > 1 && input.many !== false) lines.push("", MANY[l]);
  return { screen: "catalog", text: lines.join("\n").trim(), buttons };
}

/**
 * Разделы в Direct (153): кнопок там три, поэтому разделы — номерами в тексте
 * (номер нажимает кнопку раздела, как шаг оформления), а товары без раздела —
 * пунктом «Другие товары». Товары раздела показывает catalogCard.
 */
export function sectionsCard(input: {
  cats: Array<{ id: string; name: string }>;
  rest?: string;
  up?: string;
  head?: string;
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  const options: CardButton[] = [
    ...input.cats.map((c) => ({ label: `📁 ${c.name}`, data: `cat:${c.id}` })),
    ...(input.rest ? [{ label: CATS_REST[l], data: input.rest }] : []),
    ...(input.up ? [{ label: CATS_UP[l], data: input.up }] : []),
  ];
  return {
    screen: "catalog",
    text: [...(input.head ? [input.head] : []), CATS_HEAD[l]].join("\n"),
    buttons: options,
  };
}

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

/** Товар с вариантами (096): название и кнопка на каждый вариант, номера — для Direct. */
export function variantsCard(input: {
  title: string;
  items: CatalogItem[];
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  return {
    screen: "catalog",
    text: [
      input.title,
      CHOOSE_VARIANT[l],
      ...input.items.map((it, i) => `${i + 1}. ${it.title}`),
    ].join("\n"),
    buttons: [
      ...input.items.map((it) => ({ label: it.title, data: `open:${it.id}` })),
      { label: BACK[l], data: "cart" },
    ],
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
  /** «Чек получен — кто проверит» (171): включено у магазина; checker — имя или null. */
  eta?: { checker: string | null };
  /** Ссылка шлюза; null — выдать не получилось; нет поля — ещё не просили. */
  link?: string | null;
};

/** Действия карточки заказа, которые несут id заказа (12.8). */
/** order — открыть заказ (кнопка напоминания о выдаче, 16.4). */
export const ORDER_ACTS = [
  "paynow",
  "receipt",
  "cancel",
  "promo",
  "points",
  "langs",
  "order",
] as const;
export type OrderAct = (typeof ORDER_ACTS)[number];

/** «receipt:<id>» → действие и id; без id — id из памяти хода (старые карточки). */
export function orderActOf(data: string): { act: OrderAct; orderId: string | null } | null {
  const [head, id] = data.split(":", 2) as [string, string | undefined];
  const act = ORDER_ACTS.find((a) => a === head);
  if (!act) return null;
  return { act, orderId: id ?? null };
}

export function orderCard(input: {
  no: number;
  /**
   * id заказа (12.8): кнопки оплаты, чека, отмены и промокода несут его, и
   * нажатие на старой карточке идёт к своему заказу, а не к тому, что в памяти.
   */
  orderId?: string;
  state: "unpaid" | "partial" | "paid" | "overpaid";
  paidMinor: number;
  dueMinor: number;
  /**
   * Сколько просить сейчас, если меньше долга (135): задаток или 0 «при
   * получении». Нет поля — просим весь долг.
   */
  payNowMinor?: number;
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
  /** Нет поля — модуль баллов выключен: ни строки баланса, ни кнопки. */
  points?: OrderPointsView;
  /** Нет поля — магазин не предлагает «Все языки». */
  allLangs?: OrderAllLangsView;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  const withOrder = (kind: OrderAct) => (input.orderId ? `${kind}:${input.orderId}` : kind);
  const lines = [
    `№${input.no}`,
    ...(input.cancelled ? [CANCELLED[l]] : []),
    `${moneyWord(input.state, l)}: ${money(input.paidMinor, input.currency)}`,
  ];
  if (input.dueMinor > 0) lines.push(`${DUE[l]}: ${money(input.dueMinor, input.currency)}`);
  const askNow =
    input.payNowMinor != null && input.payNowMinor < input.dueMinor
      ? Math.max(input.payNowMinor, 0)
      : input.dueMinor;
  if (askNow < input.dueMinor && !input.cancelled)
    lines.push(askNow > 0 ? `${PAY_NOW_PART[l]}: ${money(askNow, input.currency)}` : ON_RECEIPT[l]);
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
  const points = input.points;
  if (points && points.used > 0 && points.usedMinor > 0)
    lines.push(`${POINTS_LINE[l]}: ${points.used} (−${money(points.usedMinor, input.currency)})`);
  if (points && points.balance > 0) lines.push(`${POINTS_BALANCE[l]}: ${points.balance}`);
  const pointsOpen = Boolean(
    points && points.canPoints > 0 && points.canMinor > 0 && !input.cancelled && input.dueMinor > 0,
  );
  const promoOpen = Boolean(promo?.can && !input.cancelled && input.dueMinor > 0);
  const all = input.allLangs;
  if (all?.on && all.langs.length > 1)
    lines.push(ALL_LANGS_LINE[l].replace("{langs}", all.langs.join(", ")));
  const allOpen = Boolean(all && all.can && all.extraMinor > 0 && !input.cancelled);
  if (promoOpen && promo?.ask) lines.push(PROMO_ASK[l]);
  const step = input.step ? STEP[input.step] : undefined;
  if (step) lines.push(step[l]);
  if (input.tracking) lines.push(...trackingLines(l, input.tracking));
  const payButtons: CardButton[] = [];
  const pay = input.pay;
  if (pay?.kind && !input.cancelled && askNow > 0) {
    if (pay.kind === "transfer") {
      const waiting = pay.receipt?.status === "waiting";
      if (pay.details) lines.push("", `${DETAILS[l]}:`, pay.details);
      if (pay.receipt?.status === "rejected")
        lines.push("", pay.receipt.reason ? `${REJECTED[l]}: ${pay.receipt.reason}` : REJECTED[l]);
      if (waiting)
        lines.push(
          "",
          pay.eta ? PROOF_ETA[l].replace("{who}", pay.eta.checker ?? PROOF_SELLER[l]) : CHECKING[l],
        );
      else if (pay.askReceipt) lines.push("", SEND_PHOTO[l]);
      else payButtons.push({ label: RECEIPT[l], data: withOrder("receipt") });
    } else if (pay.link) {
      payButtons.push({ label: PAY_NOW[l], data: withOrder("paynow"), url: pay.link });
    } else if (pay.link === null) {
      lines.push("", LINK_FAILED[l]);
    } else {
      payButtons.push({ label: PAY_NOW[l], data: withOrder("paynow") });
    }
  }
  return {
    screen: "order",
    text: lines.join("\n"),
    buttons: [
      ...payButtons,
      ...(input.cancellable ? [{ label: CANCEL[l], data: withOrder("cancel") }] : []),
      ...(promoOpen && !promo?.ask ? [{ label: PROMO_BTN[l], data: withOrder("promo") }] : []),
      ...(pointsOpen && points
        ? [
            {
              label: POINTS_BTN[l]
                .replace("{n}", String(points.canPoints))
                .replace("{sum}", money(points.canMinor, input.currency)),
              data: withOrder("points"),
            },
          ]
        : []),
      ...(allOpen && all
        ? [
            {
              label: (all.on ? ALL_LANGS_OFF_BTN[l] : ALL_LANGS_BTN[l])
                .replace("{n}", String(all.langs.length))
                .replace("{sum}", money(all.extraMinor, input.currency)),
              data: withOrder("langs"),
            },
          ]
        : []),
      // Ведёт в каталог (корзины строками в v4 нет, 10.6) — и называется «Каталог».
      { label: CATALOG[l], data: "cart" },
      { label: BACK[l], data: "back" },
      { label: HUMAN[l], data: "human" },
    ],
  };
}

/** Голосовое без модели просит кнопку. Заказа в ответе нет. */
export function voiceCard(lang?: string): ShopCard {
  return { screen: "catalog", text: VOICE[langOf(lang ?? "ru")], buttons: [] };
}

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
