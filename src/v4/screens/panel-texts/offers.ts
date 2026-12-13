import type { SellerLang } from "../screens";

/** Карточка «Акции» на странице промокодов (132): строки панели v4 на 4 языках. */
export const OFFERS = {
  loTitle: {
    ru: "Ограниченные предложения",
    kk: "Шектеулі ұсыныстар",
    en: "Limited offers",
    uz: "Cheklangan takliflar",
  },
  loHint: {
    ru: "Скидка на товар до даты и, по желанию, на N штук. Цена со скидкой сразу в боте, Direct и заказе; в карточке — «Акция −20% до …» и остаток. Проданное считается с начала акции по всем заказам товара, отменённые не в счёт.",
    kk: "Тауарға күнге дейін және қаласаңыз N данаға жеңілдік. Жеңілдікті баға бірден ботта, Direct-те және тапсырыста; карточкада — «Акция −20% … дейін» және қалдық. Сатылғаны акция басталғаннан бері тауардың барлық тапсырысы бойынша есептеледі, бас тартылғандар есептелмейді.",
    en: "A discount on a product until a date and, optionally, for N pieces. The sale price shows right away in the bot, Direct and the order; the card says “Sale −20% until …” and how many are left. Sold pieces count all orders of the product since the start, cancelled ones excluded.",
    uz: "Mahsulotga sanagacha va xohlasangiz N donaga chegirma. Chegirmali narx darhol botda, Direct va buyurtmada; kartochkada — «Aksiya −20% … gacha» va qoldiq. Sotilgani aksiya boshlanganidan beri mahsulotning barcha buyurtmalari bo'yicha hisoblanadi, bekor qilinganlar hisobga olinmaydi.",
  },
  loProduct: { ru: "Товар", kk: "Тауар", en: "Product", uz: "Mahsulot" },
  loPercent: { ru: "Скидка, %", kk: "Жеңілдік, %", en: "Discount, %", uz: "Chegirma, %" },
  loNewPrice: {
    ru: "или новая цена",
    kk: "немесе жаңа баға",
    en: "or new price",
    uz: "yoki yangi narx",
  },
  loEnds: { ru: "До", kk: "Дейін", en: "Until", uz: "Gacha" },
  loLimit: {
    ru: "Штук (необязательно)",
    kk: "Дана (міндетті емес)",
    en: "Pieces (optional)",
    uz: "Dona (ixtiyoriy)",
  },
  loCreate: {
    ru: "Запустить акцию",
    kk: "Акцияны бастау",
    en: "Start the offer",
    uz: "Aksiyani boshlash",
  },
  loStop: { ru: "Остановить", kk: "Тоқтату", en: "Stop", uz: "To'xtatish" },
  loAnnounce: {
    ru: "Позвать покупателей",
    kk: "Сатып алушыларды шақыру",
    en: "Invite buyers",
    uz: "Xaridorlarni chaqirish",
  },
  loAnnounceAsk: {
    ru: "Отправить сообщение об акции всем покупателям магазина? Это можно сделать один раз. За 36 часов до конца им придёт одно напоминание.",
    kk: "Акция туралы хабарды дүкеннің барлық сатып алушыларына жіберу керек пе? Бұл бір рет қана болады. Аяқталуына 36 сағат қалғанда оларға бір еске салу келеді.",
    en: "Send a message about the offer to all buyers of the shop? This can be done once. 36 hours before the end they get one reminder.",
    uz: "Aksiya haqidagi xabarni do'konning barcha xaridorlariga yuborishmi? Buni bir marta qilish mumkin. Tugashiga 36 soat qolganda ularga bitta eslatma keladi.",
  },
  loAnnounced: {
    ru: "Позвали: {n}",
    kk: "Шақырылды: {n}",
    en: "Invited: {n}",
    uz: "Chaqirildi: {n}",
  },
  loAnnounceAgain: {
    ru: "Покупателей уже звали",
    kk: "Сатып алушылар бұрын шақырылған",
    en: "Buyers were already invited",
    uz: "Xaridorlar allaqachon chaqirilgan",
  },
  loAnnounceOver: {
    ru: "Акция не идёт — звать некуда",
    kk: "Акция жүріп жатқан жоқ — шақыруға болмайды",
    en: "The offer is not live, so there is nothing to invite to",
    uz: "Aksiya davom etmayapti — chaqirib bo'lmaydi",
  },
  loReminded: {
    ru: "напоминание ушло",
    kk: "еске салу жіберілді",
    en: "reminder queued",
    uz: "eslatma yuborildi",
  },
  loLive: { ru: "идёт", kk: "жүріп жатыр", en: "live", uz: "davom etmoqda" },
  loOver: { ru: "закончилась", kk: "аяқталды", en: "over", uz: "tugadi" },
  loSold: { ru: "продано", kk: "сатылды", en: "sold", uz: "sotildi" },
  loNone: { ru: "Акций нет", kk: "Акциялар жоқ", en: "No offers", uz: "Aksiyalar yo'q" },
  loSaved: {
    ru: "Акция запущена",
    kk: "Акция басталды",
    en: "Offer started",
    uz: "Aksiya boshlandi",
  },
  loBad: {
    ru: "Проверьте: скидка 1–99 % или новая цена ниже цены товара, дата окончания в будущем",
    kk: "Тексеріңіз: жеңілдік 1–99 % немесе жаңа баға тауар бағасынан төмен, аяқталу күні болашақта",
    en: "Check: a 1–99% discount or a new price below the product price, and an end date in the future",
    uz: "Tekshiring: chegirma 1–99 % yoki yangi narx mahsulot narxidan past, tugash sanasi kelajakda",
  },
} satisfies Record<string, Record<SellerLang, string>>;
