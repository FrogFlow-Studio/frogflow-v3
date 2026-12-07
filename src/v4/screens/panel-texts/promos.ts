import type { SellerLang } from "../screens";

/** Страница «Промокоды»: строки панели v4 на 4 языках. */
export const PROMOS = {
  promosTitle: {
    ru: "Промокоды (v4)",
    kk: "Промокодтар (v4)",
    en: "Promo codes (v4)",
    uz: "Promokodlar (v4)",
  },
  promosSubtitle: {
    ru: "Покупатель вводит код на карточке заказа до оплаты. Отменённый заказ код возвращает.",
    kk: "Сатып алушы кодты төлемге дейін тапсырыс карточкасында енгізеді. Бас тартылған тапсырыс кодты қайтарады.",
    en: "The buyer enters the code on the order card before paying. A cancelled order returns the code.",
    uz: "Xaridor kodni to'lovdan oldin buyurtma kartochkasida kiritadi. Bekor qilingan buyurtma kodni qaytaradi.",
  },
  promoCode: {
    ru: "Код",
    kk: "Код",
    en: "Code",
    uz: "Kod",
  },
  promoPercent: {
    ru: "Процент",
    kk: "Пайыз",
    en: "Percent",
    uz: "Foiz",
  },
  promoFixed: {
    ru: "Сумма",
    kk: "Сома",
    en: "Amount",
    uz: "Summa",
  },
  promoValue: {
    ru: "Скидка",
    kk: "Жеңілдік",
    en: "Discount",
    uz: "Chegirma",
  },
  promoMaxUses: {
    ru: "Сколько раз всего (пусто — без ограничения)",
    kk: "Барлығы неше рет (бос — шексіз)",
    en: "Uses in total (empty — no limit)",
    uz: "Jami necha marta (bo'sh — cheklovsiz)",
  },
  promoOnce: {
    ru: "Один раз на покупателя",
    kk: "Бір сатып алушыға бір рет",
    en: "Once per buyer",
    uz: "Bir xaridorga bir marta",
  },
  promoExpires: {
    ru: "Действует до (пусто — бессрочно)",
    kk: "Мерзімі (бос — мерзімсіз)",
    en: "Valid until (empty — no end date)",
    uz: "Amal qilish muddati (bo'sh — muddatsiz)",
  },
  promoCreate: {
    ru: "Создать промокод",
    kk: "Промокод жасау",
    en: "Create promo code",
    uz: "Promokod yaratish",
  },
  promoCreated: {
    ru: "Промокод создан",
    kk: "Промокод жасалды",
    en: "Promo code created",
    uz: "Promokod yaratildi",
  },
  promoTaken: {
    ru: "Такой код уже есть",
    kk: "Мұндай код бар",
    en: "This code already exists",
    uz: "Bunday kod allaqachon bor",
  },
  promoBad: {
    ru: "Код — 3–32 буквы или цифры, без пробелов; процент — от 1 до 100",
    kk: "Код — 3–32 әріп немесе сан, бос орынсыз; пайыз — 1-ден 100-ге дейін",
    en: "Code: 3–32 letters or digits, no spaces; percent: 1 to 100",
    uz: "Kod — 3–32 harf yoki raqam, bo'shliqsiz; foiz — 1 dan 100 gacha",
  },
  promoUsed: {
    ru: "Использован",
    kk: "Қолданылды",
    en: "Used",
    uz: "Ishlatilgan",
  },
  promoOff: {
    ru: "Выключить",
    kk: "Өшіру",
    en: "Turn off",
    uz: "O'chirish",
  },
  promoOn: {
    ru: "Включить",
    kk: "Қосу",
    en: "Turn on",
    uz: "Yoqish",
  },
  promoInactive: {
    ru: "выключен",
    kk: "өшірулі",
    en: "off",
    uz: "o'chirilgan",
  },
  promoNone: {
    ru: "Промокодов пока нет.",
    kk: "Әзірге промокодтар жоқ.",
    en: "No promo codes yet.",
    uz: "Hozircha promokodlar yo'q.",
  },
} satisfies Record<string, Record<SellerLang, string>>;
