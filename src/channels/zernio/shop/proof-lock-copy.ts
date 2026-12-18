import type { Locale } from "@/core/i18n/locale";

/**
 * Фразы настройки «после чека скрывать каталог и корзину» (proof-lock). Четыре
 * языка. Ссылки — кнопками; строка про ссылки зависит от того, какие есть.
 */
export type ProofLockCopy = {
  /** Покупатель жмёт каталог или корзину, а его чек ещё на проверке. */
  locked: (no: number) => string;
  /** Дописка к «чек получен»: каталог здесь закрыт до проверки. */
  note: string;
  /** Строка над кнопками-ссылками: есть и бот, и сайт. */
  linksBoth: string;
  /** Есть только бот. */
  linksBot: string;
  /** Есть только сайт. */
  linksStore: string;
  /** Подпись кнопки бота (до 20 знаков). */
  botBtn: string;
  /** Подпись кнопки сайта (до 20 знаков). */
  storeBtn: string;
};

export const PROOF_LOCK_COPY: Record<Locale, ProofLockCopy> = {
  ru: {
    locked: (no) =>
      `Чек по заказу #${no} на проверке у продавца. Пока заказ не подтверждён, каталог и корзина здесь не открываются. Ответ по заказу придёт сюда.`,
    note: "Пока заказ на проверке, каталог и корзина здесь не открываются.",
    linksBoth: "Полный каталог есть в Telegram-боте и на сайте магазина 👇",
    linksBot: "Полный каталог есть в Telegram-боте магазина 👇",
    linksStore: "Полный каталог есть на сайте магазина 👇",
    botBtn: "Telegram-бот",
    storeBtn: "Сайт магазина",
  },
  kk: {
    locked: (no) =>
      `#${no} тапсырыс бойынша чек сатушыда тексерілуде. Тапсырыс расталғанша, каталог пен себет мұнда ашылмайды. Тапсырыс туралы жауап осында келеді.`,
    note: "Тапсырыс тексерілгенше, каталог пен себет мұнда ашылмайды.",
    linksBoth: "Толық каталог дүкеннің Telegram-ботында және сайтында бар 👇",
    linksBot: "Толық каталог дүкеннің Telegram-ботында бар 👇",
    linksStore: "Толық каталог дүкен сайтында бар 👇",
    botBtn: "Telegram-бот",
    storeBtn: "Дүкен сайты",
  },
  en: {
    locked: (no) =>
      `The receipt for order #${no} is being checked by the seller. Until the order is confirmed, the catalog and cart don’t open here. The answer about your order will come here.`,
    note: "While the order is being checked, the catalog and cart don’t open here.",
    linksBoth: "The full catalog is in the shop’s Telegram bot and on its website 👇",
    linksBot: "The full catalog is in the shop’s Telegram bot 👇",
    linksStore: "The full catalog is on the shop’s website 👇",
    botBtn: "Telegram bot",
    storeBtn: "Shop website",
  },
  uz: {
    locked: (no) =>
      `#${no} buyurtma cheki sotuvchida tekshirilmoqda. Buyurtma tasdiqlanmaguncha katalog va savat bu yerda ochilmaydi. Buyurtma bo‘yicha javob shu yerga keladi.`,
    note: "Buyurtma tekshirilayotganda katalog va savat bu yerda ochilmaydi.",
    linksBoth: "To‘liq katalog do‘konning Telegram-botida va saytida bor 👇",
    linksBot: "To‘liq katalog do‘konning Telegram-botida bor 👇",
    linksStore: "To‘liq katalog do‘kon saytida bor 👇",
    botBtn: "Telegram-bot",
    storeBtn: "Do‘kon sayti",
  },
};
