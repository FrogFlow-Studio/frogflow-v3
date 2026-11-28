import { sha256Hex } from "@/lib/hash";
import { productCard } from "../channels/card";
import { openCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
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
}): string {
  const lang = langOf(input.lang ?? "ru");
  const card = productCard({
    title: input.title,
    totalMinor: input.priceMinor,
    currency: input.currency,
    offerId: "SHELFKEY",
    lang,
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
}): string {
  const lines = [input.money];
  if (input.receipt)
    lines.push(`${input.receipt.status} ${input.receipt.fingerprint.slice(0, 12)}`);
  if (input.step) lines.push(input.step);
  for (const event of input.events) lines.push(`${event.by} · ${event.kind}`);
  return lines.join("\n");
}

export function buyerCardText(input: {
  orders: number;
  blocked: boolean;
  language: string;
  channel: string;
  lang?: string;
}): string {
  const lang = langOf(input.lang ?? "ru");
  return [
    `${ORDERS[lang]}: ${input.orders}`,
    input.blocked ? BLOCKED[lang] : FREE[lang],
    input.language,
    input.channel,
  ].join("\n");
}

/** Экран денег читает книгу. Сам в книгу не пишет. */
export function moneyBoardText(input: {
  sales: { day: string; amountMinor: number; currency: string }[];
  methods: { kind: string; currency: string }[];
  overMinor: number;
  dueMinor: number;
  currency: string;
  lang?: string;
}): string {
  const lang = langOf(input.lang ?? "ru");
  const lines = input.sales.map((s) => `${s.day} ${money(s.amountMinor, s.currency)}`);
  for (const method of input.methods) lines.push(`${method.kind} ${method.currency}`);
  lines.push(`${OVER[lang]} ${money(input.overMinor, input.currency)}`);
  lines.push(`${DUE[lang]} ${money(input.dueMinor, input.currency)}`);
  return lines.join("\n");
}

/** Каналы без токена и ключа: они у оператора. */
export function channelDesk(shopUrl: string, lang?: string): string {
  langOf(lang ?? "ru");
  return ["Telegram", "Instagram", "WhatsApp", shopUrl, "posts"].join("\n");
}

export const SETTINGS_LINKS = [
  { to: "/admin/settings", hash: "team" },
  { to: "/admin/bot-texts" },
  { to: "/admin/modules" },
  { to: "/admin/billing" },
  { to: "/admin/log" },
  { to: "/admin/help/start" },
] as const;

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
