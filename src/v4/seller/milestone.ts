import type { V4Db } from "../core/db";
import type { CardLang } from "../channels/card";

/**
 * Дыры вехи 1. Прибыль не складывает валюты и не попадает в карточку покупателя.
 * Баллы только прибавляются в то же поле, что у v1 (loyalty_points), один раз
 * на оплаченный заказ. Неподтверждённая почта и неоплаченный заказ баллы не двигают.
 */

export type CurrencyProfit = {
  currency: string;
  revenue: number;
  cost: number;
  profit: number;
};

/** Консультант без продаж прибыль не видит. Продающий магазин — видит, в том числе бухгалтер. */
export function showProfit(sells: boolean): boolean {
  return sells;
}

const n = (v: unknown) => Number(v ?? 0) || 0;

export async function profitByCurrency(db: V4Db, botId: string): Promise<CurrencyProfit[]> {
  const rows = await db.call("profit_by_currency", { p_bot_id: botId });
  const raw = rows[0]?.profit_by_currency;
  const list = Array.isArray(raw) ? raw : [];
  return list.map((row) => {
    const c = row as Record<string, unknown>;
    return {
      currency: String(c.currency),
      revenue: n(c.revenue),
      cost: n(c.cost),
      profit: n(c.profit),
    };
  });
}

const BLOCKED: Record<CardLang, string> = {
  ru: "Сейчас каталог для вас закрыт. Если это ошибка, нажмите кнопку — продавец посмотрит.",
  kk: "Қазір каталог сіз үшін жабық. Қате болса, батырманы басыңыз — сатушы қарайды.",
  en: "The catalog is closed for you right now. If this is a mistake, press the button and the seller will look.",
  uz: "Hozir katalog siz uchun yopiq. Xato bo'lsa, tugmani bosing — sotuvchi qaraydi.",
};
const BLOCKED_BTN: Record<CardLang, string> = {
  ru: "Позвать продавца",
  kk: "Сатушыны шақыру",
  en: "Call the seller",
  uz: "Sotuvchini chaqirish",
};

export function blockedText(lang: string): string {
  return BLOCKED[langOf(lang)];
}
export function blockedButton(lang: string): { label: string; data: string } {
  return { label: BLOCKED_BTN[langOf(lang)], data: "human" };
}

export async function buyerIsBlocked(db: V4Db, botId: string, buyerId: string): Promise<boolean> {
  const rows = await db.call("buyer_block", { p_bot_id: botId, p_buyer_id: buyerId });
  const reason = rows[0]?.buyer_block;
  return typeof reason === "string" && reason.length > 0;
}

const BUY: Record<CardLang, string> = {
  ru: "Купить",
  kk: "Сатып алу",
  en: "Buy",
  uz: "Sotib olish",
};
const PRICE: Record<CardLang, string> = {
  ru: "Цена набора",
  kk: "Жинақ бағасы",
  en: "Bundle price",
  uz: "To'plam narxi",
};
const OFF: Record<CardLang, string> = {
  ru: "Скидка набора",
  kk: "Жинақ жеңілдігі",
  en: "Bundle discount",
  uz: "To'plam chegirmasi",
};
const IN: Record<CardLang, string> = {
  ru: "В наборе",
  kk: "Жинақта",
  en: "In the bundle",
  uz: "To'plamda",
};

function langOf(lang: string): CardLang {
  return lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";
}
const money = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;

/** Одна карточка набора. Себестоимость в текст не входит. */
export function bundleCard(input: {
  title: string;
  items: string[];
  priceMinor: number;
  discountMinor: number;
  currency: string;
  bundleId: string;
  lang?: string;
}): { text: string; buttons: { label: string; data: string }[] } {
  const l = langOf(input.lang ?? "ru");
  const text = [
    input.title,
    `${IN[l]}: ${input.items.join(", ")}`,
    `${PRICE[l]}: ${money(input.priceMinor, input.currency)}`,
    `${OFF[l]}: ${money(input.discountMinor, input.currency)}`,
  ].join("\n");
  return {
    text,
    buttons: [{ label: BUY[l], data: `bundle:${input.bundleId}` }],
  };
}

const WON: Record<CardLang, string> = {
  ru: "Вы выиграли розыгрыш «{title}». Напишите нам, и мы отправим приз.",
  kk: "Сіз «{title}» ұтыс ойынында жеңімпаз атандыңыз. Бізге жазыңыз, жүлдені жібереміз.",
  en: "You won the draw “{title}”. Message us and we will send the prize.",
  uz: "Siz «{title}» o'yinida g'olib bo'ldingiz. Bizga yozing, sovg'ani yuboramiz.",
};

export function raffleWinnerText(title: string, lang?: string): string {
  return WON[langOf(lang ?? "ru")].replace("{title}", title);
}

const STEP: Record<CardLang, string> = {
  ru: "Сделка перешла на шаг «{step}».",
  kk: "Мәміле «{step}» қадамына өтті.",
  en: "The deal moved to step “{step}”.",
  uz: "Bitim «{step}» qadamiga o'tdi.",
};

export function dealStepText(step: string, lang?: string): string {
  return STEP[langOf(lang ?? "ru")].replace("{step}", step);
}

const POINTS: Record<CardLang, string> = {
  ru: "Баллы",
  kk: "Ұпайлар",
  en: "Points",
  uz: "Ballar",
};

export function pointsLine(points: number, lang?: string): string {
  return `${POINTS[langOf(lang ?? "ru")]}: ${points}`;
}

/**
 * Прибавка в public.bot_users.loyalty_points. Всю сумму не переписываем.
 * Неоплаченный заказ и неподтверждённая почта возвращают 0 и поле не трогают.
 * Два вызова с одним заказом дают одну прибавку.
 */
export async function addLoyaltyPoints(
  db: V4Db,
  raw: {
    query: (sql: string, params?: unknown[]) => Promise<{ rows: { loyalty_points: number }[] }>;
  },
  input: {
    botId: string;
    userKey: string;
    orderId: string;
    delta: number;
    emailConfirmed: boolean | null;
  },
): Promise<number> {
  if (input.emailConfirmed === false) return 0;
  const rows = await db.call("earn_order_points", {
    p_bot_id: input.botId,
    p_order_id: input.orderId,
    p_delta: input.delta,
    p_by: "shop",
  });
  const added = n(rows[0]?.earn_order_points);
  if (added <= 0) return 0;
  await raw.query(
    `update public.bot_users set loyalty_points = loyalty_points + $3
      where bot_id = $1 and user_key = $2`,
    [input.botId, input.userKey, added],
  );
  return added;
}
