import type { SellerLang } from "../screens";

/** Страница «Деньги»: строки панели v4 на 4 языках. */
export const MONEY = {
  moneyTitle: {
    ru: "Сверка дня",
    kk: "Күн салыстыруы",
    en: "Daily reconciliation",
    uz: "Kunlik solishtirish",
  },
  moneySubtitle: {
    ru: "Сколько пришло за день и сколько ждали по заказам — разница видна сразу",
    kk: "Күн ішінде қанша түсті және тапсырыстар бойынша қанша күтілді — айырма бірден көрінеді",
    en: "What came in today versus what orders were due — the gap shows at once",
    uz: "Kun davomida qancha tushdi va buyurtmalar bo'yicha qancha kutilgan edi — farq darhol ko'rinadi",
  },
  moneyDay: { ru: "День", kk: "Күн", en: "Day", uz: "Kun" },
  moneyCame: { ru: "Пришло", kk: "Түсті", en: "Came in", uz: "Tushdi" },
  moneyExpected: {
    ru: "По заказам",
    kk: "Тапсырыстар бойынша",
    en: "Due on orders",
    uz: "Buyurtmalar bo'yicha",
  },
  moneyDiff: { ru: "Разница", kk: "Айырма", en: "Difference", uz: "Farq" },
  moneyRefunds: { ru: "Возвраты", kk: "Қайтарулар", en: "Refunds", uz: "Qaytarishlar" },
  moneyRevenue: { ru: "Выручка", kk: "Түсім", en: "Revenue", uz: "Tushum" },
  moneyCost: { ru: "Себестоимость", kk: "Өзіндік құн", en: "Cost", uz: "Tannarx" },
  moneyProfit: { ru: "Прибыль", kk: "Пайда", en: "Profit", uz: "Foyda" },
  moneyNothing: {
    ru: "За этот день оплат нет",
    kk: "Бұл күні төлемдер жоқ",
    en: "No payments on this day",
    uz: "Bu kunda to'lovlar yo'q",
  },
  moneyLines: {
    ru: "Расхождения: {n}",
    kk: "Айырмашылықтар: {n}",
    en: "Mismatches: {n}",
    uz: "Farqlar: {n}",
  },
  moneyLinesMore: {
    ru: "Показаны первые {shown} из {n}",
    kk: "{n} ішінен алғашқы {shown} көрсетілді",
    en: "Showing the first {shown} of {n}",
    uz: "{n} tadan birinchi {shown} tasi ko'rsatildi",
  },
  lineShort: { ru: "Недоплата", kk: "Толық төленбеген", en: "Underpaid", uz: "Kam to'langan" },
  lineOver: { ru: "Переплата", kk: "Артық төленген", en: "Overpaid", uz: "Ortiqcha to'langan" },
  lineOtherCurrency: {
    ru: "Оплата не в валюте заказа",
    kk: "Төлем тапсырыс валютасында емес",
    en: "Paid in another currency",
    uz: "To'lov buyurtma valyutasida emas",
  },
  lineCancelled: {
    ru: "Оплата по отменённому заказу",
    kk: "Жойылған тапсырыс бойынша төлем",
    en: "Payment on a cancelled order",
    uz: "Bekor qilingan buyurtma bo'yicha to'lov",
  },
  lineNoOrder: {
    ru: "Оплата без заказа",
    kk: "Тапсырыссыз төлем",
    en: "Payment without an order",
    uz: "Buyurtmasiz to'lov",
  },
  linePayRef: { ru: "платёж", kk: "төлем", en: "payment", uz: "to'lov" },
} satisfies Record<string, Record<SellerLang, string>>;
