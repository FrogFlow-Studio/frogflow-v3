import type { SellerLang } from "../screens";

/** Страница «Покупатели»: строки панели v4 на 4 языках. */
export const BUYERS = {
  buyersTitle: {
    ru: "Покупатели (v4)",
    kk: "Сатып алушылар (v4)",
    en: "Buyers (v4)",
    uz: "Xaridorlar (v4)",
  },
  buyersSubtitle: {
    ru: "Кто писал магазину: каналы связи, заказы и оплаты. Новые сверху.",
    kk: "Дүкенге кім жазды: байланыс арналары, тапсырыстар мен төлемдер. Жаңалары жоғарыда.",
    en: "Who wrote to the shop: contact channels, orders and payments. Newest first.",
    uz: "Do'konga kim yozgan: aloqa kanallari, buyurtmalar va to'lovlar. Yangilari yuqorida.",
  },
  buyersMore: { ru: "Показать ещё", kk: "Тағы көрсету", en: "Show more", uz: "Yana ko'rsatish" },
  buyerNoName: { ru: "Без имени", kk: "Атсыз", en: "No name", uz: "Ismsiz" },
  buyerBlocked: {
    ru: "Заблокирован: каталог закрыт",
    kk: "Бұғатталған: каталог жабық",
    en: "Blocked: catalog closed",
    uz: "Bloklangan: katalog yopiq",
  },
  buyerBlock: { ru: "Заблокировать", kk: "Бұғаттау", en: "Block", uz: "Bloklash" },
  buyerUnblock: {
    ru: "Разблокировать",
    kk: "Бұғаттан шығару",
    en: "Unblock",
    uz: "Blokdan chiqarish",
  },
  buyerBlockReason: {
    ru: "Причина блокировки (увидите только вы)",
    kk: "Бұғаттау себебі (тек сіз көресіз)",
    en: "Reason for blocking (only you will see it)",
    uz: "Bloklash sababi (faqat siz ko'rasiz)",
  },
  buyerForget: {
    ru: "Удалить данные по просьбе",
    kk: "Өтініш бойынша деректерді жою",
    en: "Erase data on request",
    uz: "So'rov bo'yicha ma'lumotlarni o'chirish",
  },
  buyerForgetConfirm: {
    ru: "Стереть имя, почту, сообщения и адрес доставки этого покупателя? Суммы и номера заказов останутся. Отменить нельзя.",
    kk: "Осы сатып алушының атын, поштасын, хабарламаларын және жеткізу мекенжайын өшіру керек пе? Тапсырыс сомалары мен нөмірлері қалады. Қайтару мүмкін емес.",
    en: "Erase this buyer's name, email, messages and delivery address? Order amounts and numbers stay. This cannot be undone.",
    uz: "Bu xaridorning ismi, pochtasi, xabarlari va yetkazish manzili o'chirilsinmi? Buyurtma summalari va raqamlari qoladi. Qaytarib bo'lmaydi.",
  },
  buyerForgotten: {
    ru: "Данные покупателя удалены",
    kk: "Сатып алушы деректері жойылды",
    en: "Buyer's data erased",
    uz: "Xaridor ma'lumotlari o'chirildi",
  },
  buyerHasOpenOrders: {
    ru: "У покупателя есть открытый заказ: сначала выдайте или отмените его",
    kk: "Сатып алушының ашық тапсырысы бар: алдымен оны беріңіз немесе болдырмаңыз",
    en: "The buyer has an open order: fulfil or cancel it first",
    uz: "Xaridorda ochiq buyurtma bor: avval uni topshiring yoki bekor qiling",
  },
  buyerOrders: {
    ru: "заказов: {n}, оплачено: {p}",
    kk: "тапсырыс: {n}, төленді: {p}",
    en: "orders: {n}, paid: {p}",
    uz: "buyurtmalar: {n}, to'langan: {p}",
  },
  buyerLast: {
    ru: "последний заказ",
    kk: "соңғы тапсырыс",
    en: "last order",
    uz: "oxirgi buyurtma",
  },
} satisfies Record<string, Record<SellerLang, string>>;
