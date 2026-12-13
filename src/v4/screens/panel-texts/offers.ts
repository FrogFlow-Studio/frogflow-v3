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
