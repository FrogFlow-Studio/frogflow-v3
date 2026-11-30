import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import { sellerReadiness } from "./readiness";
import type { BuyerLang } from "./texts";

/**
 * Мастер «первые 7 дней» (071, идея 9): шаги до первой продажи по делу, а не по
 * галочкам. Анкета (о магазине, оплата, доставка) → товар → способ оплаты →
 * первый разговор → первый заказ → первая оплата. Карточка видна, пока нет первой
 * оплаты, и ещё 7 дней после неё — с поздравлением.
 */
export const FIRST_STEPS = ["profile", "product", "payment", "chat", "order", "paid"] as const;
export type FirstStep = (typeof FIRST_STEPS)[number];
export type FirstWeek = {
  day: number;
  steps: { key: FirstStep; done: boolean }[];
  next: FirstStep | null;
  firstPaidAt: string | null;
  show: boolean;
};

const WEEK = 7 * 86_400_000;

export async function firstWeek(db: V4Db, botId: string, now?: Date): Promise<FirstWeek | null> {
  const r = (
    await db.call("first_week", {
      p_bot_id: botId,
      ...(now ? { p_now: now.toISOString() } : {}),
    })
  )[0]?.first_week as Record<string, unknown> | null | undefined;
  if (r === undefined) throw serverFailure("v4.first_week: пустой ответ");
  if (!r) return null;
  const ready = await sellerReadiness(db, botId);
  const missing = new Set(ready?.missing ?? ["about", "payment_terms", "delivery_terms"]);
  const firstPaidAt =
    r.first_paid_at == null ? null : new Date(String(r.first_paid_at)).toISOString();
  const done: Record<FirstStep, boolean> = {
    profile:
      !missing.has("about") && !missing.has("payment_terms") && !missing.has("delivery_terms"),
    product: Number(r.products_active) > 0,
    payment: Number(r.payment_methods) > 0,
    chat: r.chats === true,
    order: r.orders === true,
    paid: firstPaidAt !== null,
  };
  const at = (now ?? new Date()).getTime();
  return {
    day: Number(r.days ?? 1),
    steps: FIRST_STEPS.map((key) => ({ key, done: done[key] })),
    next: FIRST_STEPS.find((k) => !done[k]) ?? null,
    firstPaidAt,
    show: firstPaidAt === null || at - Date.parse(firstPaidAt) < WEEK,
  };
}

type L = Record<BuyerLang, string>;
export const FIRST_STEP_TEXT: Record<FirstStep, { title: L; hint: L }> = {
  profile: {
    title: {
      ru: "Расскажите о магазине",
      kk: "Дүкен туралы айтыңыз",
      en: "Describe your shop",
      uz: "Doʻkon haqida yozing",
    },
    hint: {
      ru: "В «ИИ-продавце» заполните: о магазине, условия оплаты, доставка. Без них бот отдаёт эти вопросы вам.",
      kk: "«ЖИ-сатушыда» толтырыңыз: дүкен туралы, төлем шарттары, жеткізу. Оларсыз бот бұл сұрақтарды сізге береді.",
      en: "In “AI seller”, fill in: about the shop, payment terms, delivery. Without them the bot passes these questions to you.",
      uz: "«SI-sotuvchi»da toʻldiring: doʻkon haqida, toʻlov shartlari, yetkazib berish. Ularsiz bot bu savollarni sizga beradi.",
    },
  },
  product: {
    title: {
      ru: "Добавьте первый товар",
      kk: "Алғашқы тауарды қосыңыз",
      en: "Add your first product",
      uz: "Birinchi mahsulotni qoʻshing",
    },
    hint: {
      ru: "В «Каталоге»: название, цена, фото и пара строк описания.",
      kk: "«Тауарлар» бөлімінде: атауы, бағасы, фотосы және бірер жол сипаттама.",
      en: "In “Catalog”: name, price, a photo and a couple of lines of description.",
      uz: "«Katalog»da: nomi, narxi, rasmi va bir-ikki qator tavsif.",
    },
  },
  payment: {
    title: {
      ru: "Подключите способ оплаты",
      kk: "Төлем тәсілін қосыңыз",
      en: "Connect a payment method",
      uz: "Toʻlov usulini ulang",
    },
    hint: {
      ru: "Ниже на этой странице, «Способ оплаты»: перевод на карту подходит для начала.",
      kk: "Осы беттің төменгі жағында, «Төлем тәсілі»: бастау үшін картаға аударым жеткілікті.",
      en: "Below on this page, “Payment method”: a card transfer is fine to start.",
      uz: "Shu sahifaning pastida, «To'lov usuli»: boshlash uchun kartaga oʻtkazma yetarli.",
    },
  },
  chat: {
    title: {
      ru: "Первый разговор",
      kk: "Алғашқы сөйлесу",
      en: "First conversation",
      uz: "Birinchi suhbat",
    },
    hint: {
      ru: "Дайте ссылку на бота в описании профиля, в сторис и знакомым. Шаг закроется, когда покупатель напишет.",
      kk: "Бот сілтемесін профиль сипаттамасына, сторисқа және таныстарыңызға беріңіз. Сатып алушы жазғанда қадам жабылады.",
      en: "Put the bot link in your profile bio, stories and send it to friends. The step closes when a buyer writes.",
      uz: "Bot havolasini profil tavsifiga, storisga va tanishlarga bering. Xaridor yozganda qadam yopiladi.",
    },
  },
  order: {
    title: {
      ru: "Первый заказ",
      kk: "Алғашқы тапсырыс",
      en: "First order",
      uz: "Birinchi buyurtma",
    },
    hint: {
      ru: "Купите сами у своего бота: так вы увидите путь покупателя и проверите оплату.",
      kk: "Өз ботыңыздан өзіңіз сатып алыңыз: сатып алушының жолын көріп, төлемді тексересіз.",
      en: "Buy from your own bot: you'll see the buyer's path and check the payment.",
      uz: "Oʻz botingizdan oʻzingiz sotib oling: xaridor yoʻlini koʻrasiz va toʻlovni tekshirasiz.",
    },
  },
  paid: {
    title: { ru: "Первая оплата", kk: "Алғашқы төлем", en: "First payment", uz: "Birinchi toʻlov" },
    hint: {
      ru: "Когда придёт чек, подтвердите его в «Сегодня»: заказ станет оплаченным.",
      kk: "Чек келгенде, оны «Бүгін» бетінде растаңыз: тапсырыс төленген болады.",
      en: "When a receipt arrives, confirm it in “Today”: the order becomes paid.",
      uz: "Chek kelganda, uni «Bugun»da tasdiqlang: buyurtma toʻlangan boʻladi.",
    },
  },
};
