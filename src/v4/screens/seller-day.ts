import { sha256Hex } from "@/lib/hash";
import { productCard } from "../channels/card";
import { openCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { courierName, type CourierProvider } from "../core/tracking";
import type { SellerLang } from "./screens";

/**
 * День продавца: строки, которые он видит. Книгу эти функции не пишут.
 * Дело — одна строка, из панели и из Telegram продавца с одним коротким ключом.
 */

const PHOTO: Record<SellerLang, string> = {
  ru: "Фото",
  kk: "Сурет",
  en: "Photo",
  uz: "Foto",
};
const BLOCKED: Record<SellerLang, string> = {
  ru: "Заблокирован",
  kk: "Бұғатталған",
  en: "Blocked",
  uz: "Bloklangan",
};
const FREE: Record<SellerLang, string> = {
  ru: "Не заблокирован",
  kk: "Бұғатталмаған",
  en: "Not blocked",
  uz: "Bloklanmagan",
};
const ORDERS: Record<SellerLang, string> = {
  ru: "Заказы",
  kk: "Тапсырыстар",
  en: "Orders",
  uz: "Buyurtmalar",
};
const POINTS_WORD: Record<SellerLang, string> = {
  ru: "Баллы",
  kk: "Ұпайлар",
  en: "Points",
  uz: "Ballar",
};
const OVER: Record<SellerLang, string> = {
  ru: "Переплата",
  kk: "Артық төлем",
  en: "Overpaid",
  uz: "Ortiqcha to'lov",
};
const DUE: Record<SellerLang, string> = {
  ru: "Долг",
  kk: "Берешек",
  en: "Still due",
  uz: "Qarz",
};
const POSTS: Record<SellerLang, string> = {
  ru: "посты",
  kk: "жазбалар",
  en: "posts",
  uz: "postlar",
};
const METHOD: Record<string, Record<SellerLang, string>> = {
  transfer: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" },
  kaspi: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" },
  prodamus: { ru: "Продамус", kk: "Продамус", en: "Prodamus", uz: "Prodamus" },
  apipay: { ru: "ApiPay", kk: "ApiPay", en: "ApiPay", uz: "ApiPay" },
  robokassa: { ru: "Робокасса", kk: "Робокасса", en: "Robokassa", uz: "Robokassa" },
};
const RECEIPT: Record<string, Record<SellerLang, string>> = {
  waiting: { ru: "Чек ждёт", kk: "Чек күтуде", en: "Receipt is waiting", uz: "Chek kutilmoqda" },
  accepted: {
    ru: "Чек принят",
    kk: "Чек қабылданды",
    en: "Receipt accepted",
    uz: "Chek qabul qilindi",
  },
  rejected: {
    ru: "Чек отклонён",
    kk: "Чек қайтарылды",
    en: "Receipt rejected",
    uz: "Chek rad etildi",
  },
};
const STEP: Record<string, Record<SellerLang, string>> = {
  accepted: { ru: "Принят", kk: "Қабылданды", en: "Accepted", uz: "Qabul qilindi" },
  working: { ru: "В работе", kk: "Жұмыста", en: "In progress", uz: "Ishlanmoqda" },
  ready: { ru: "Готов", kk: "Дайын", en: "Ready", uz: "Tayyor" },
  handed: { ru: "Передан", kk: "Тапсырылды", en: "Handed over", uz: "Topshirildi" },
};
const KIND: Record<string, Record<SellerLang, string>> = {
  payment: { ru: "оплата", kk: "төлем", en: "payment", uz: "to'lov" },
  refund: { ru: "возврат", kk: "қайтару", en: "refund", uz: "qaytarish" },
  receipt_submitted: { ru: "чек", kk: "чек", en: "receipt", uz: "chek" },
  fulfillment: { ru: "выдача", kk: "беру", en: "fulfillment", uz: "berish" },
};

const TRACK: Record<SellerLang, string> = {
  ru: "трек-номер",
  kk: "трек-нөмір",
  en: "tracking number",
  uz: "trek-raqam",
};

function word(
  map: Record<string, Record<SellerLang, string>>,
  key: string,
  lang: SellerLang,
): string {
  return map[key]?.[lang] ?? key;
}

const BARE_ROLE = new Set(["seller", "operator", "buyer", "panel", "telegram"]);

/** После двоеточия — логин. Голая роль в строке не остаётся. */
function person(by: string): string {
  const i = by.indexOf(":");
  if (i > 0 && i < by.length - 1) return by.slice(i + 1);
  if (BARE_ROLE.has(by)) return "—";
  return by;
}

function langOf(lang: string): SellerLang {
  return lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";
}

function money(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

/** Каталог показывает цену и те кнопки, что уйдут в чат. Без фото снимок не обещает. */
export function catalogShelf(input: {
  title: string;
  priceMinor: number;
  currency: string;
  lang?: string;
  photo: boolean;
  productId?: string;
  shopBase?: string;
}): string {
  const lang = langOf(input.lang ?? "ru");
  const card = productCard({
    title: input.title,
    totalMinor: input.priceMinor,
    currency: input.currency,
    offerId: "SHELFKEY",
    lang,
    ...(input.productId ? { productId: input.productId } : {}),
    ...(input.shopBase ? { shopBase: input.shopBase } : {}),
  });
  const lines = [
    input.title,
    money(input.priceMinor, input.currency),
    card.buttons.map((b) => b.label).join(" · "),
  ];
  if (input.photo) lines.push(PHOTO[lang]);
  return lines.join("\n");
}

export function orderSheetText(input: {
  money: string;
  receipt: { fingerprint: string; status: string } | null;
  step: string | null;
  events: { by: string; kind: string }[];
  tracking?: {
    number: string | null;
    url: string | null;
    courier?: { provider: CourierProvider; phone: string | null };
  } | null;
  lang?: string;
}): string {
  const lang = langOf(input.lang ?? "ru");
  const lines = [input.money];
  if (input.receipt) lines.push(word(RECEIPT, input.receipt.status, lang));
  if (input.step) lines.push(word(STEP, input.step, lang));
  const track = input.tracking;
  if (track?.courier) {
    // Курьер (130): служба, телефон и ссылка — продавец видит, кому передал.
    const parts = [courierName(lang, track.courier.provider), track.courier.phone, track.url];
    lines.push(`🚚 ${parts.filter(Boolean).join(" · ")}`);
  } else if (track) lines.push(`${TRACK[lang]}: ${track.number ?? track.url ?? ""}`);
  for (const event of input.events)
    lines.push(`${person(event.by)} · ${word(KIND, event.kind, lang)}`);
  return lines.join("\n");
}

export function buyerCardText(input: {
  orders: number;
  blocked: boolean;
  language: string;
  channel: string;
  lang?: string;
  points?: number;
}): string {
  const lang = langOf(input.lang ?? "ru");
  return [
    `${ORDERS[lang]}: ${input.orders}`,
    input.blocked ? BLOCKED[lang] : FREE[lang],
    input.language,
    input.channel,
    ...(input.points === undefined ? [] : [`${POINTS_WORD[lang]}: ${input.points}`]),
  ].join("\n");
}

/** Экран денег читает книгу. Сам в книгу не пишет. */
export function moneyBoardText(input: {
  sales: { day: string; amountMinor: number; currency: string }[];
  methods: { kind: string; currency: string }[];
  balances: { currency: string; dueMinor: number; overMinor: number }[];
  lang?: string;
}): string {
  const lang = langOf(input.lang ?? "ru");
  const lines = input.sales.map((s) => `${s.day} ${money(s.amountMinor, s.currency)}`);
  for (const method of input.methods)
    lines.push(`${word(METHOD, method.kind, lang)} ${method.currency}`);
  for (const row of input.balances) {
    if (row.overMinor > 0) lines.push(`${OVER[lang]} ${money(row.overMinor, row.currency)}`);
    if (row.dueMinor > 0) lines.push(`${DUE[lang]} ${money(row.dueMinor, row.currency)}`);
  }
  return lines.join("\n");
}

/** Каналы без токена и ключа: они у оператора. */
export function channelDesk(shopUrl: string, lang?: string): string {
  const l = langOf(lang ?? "ru");
  return ["Telegram", "Instagram", "WhatsApp", shopUrl, POSTS[l]].join("\n");
}

/** Одна строка дела. Повтор той же строки второго дела не открывает. */
export async function noteCase(db: V4Db, input: { botId: string; line: string; by: string }) {
  const line = input.line.trim();
  if (!line) return { ok: false as const, code: "empty" };
  const opened = await openCase(db, {
    botId: input.botId,
    kind: "seller_request",
    dedupeKey: `n:${sha256Hex(line).slice(0, 16)}`,
    by: input.by,
    detail: { line },
  });
  if (!opened.ok) return opened;
  return { ok: true as const, ...opened.value, line };
}
