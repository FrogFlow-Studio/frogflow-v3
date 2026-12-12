import type { SellerLang } from "../screens";

/** Строка дела и трек-номер (на «Сегодня» и в «Разговорах»): строки панели v4 на 4 языках. */
export const CASES = {
  due: { ru: "Срок", kk: "Мерзімі", en: "Due", uz: "Muddat" },
  rejectReason: {
    ru: "Почему не пришли? Причина сохранится в истории заказа.",
    kk: "Неге түспеді? Себебі тапсырыс тарихында сақталады.",
    en: "Why wasn't it received? The reason is kept in the order history.",
    uz: "Nega tushmadi? Sabab buyurtma tarixida saqlanadi.",
  },
  confirmAccept: {
    ru: "Подтвердить, что деньги пришли? Заказ станет оплаченным на всю сумму к оплате.",
    kk: "Ақша түскенін растайсыз ба? Тапсырыс төленетін толық сомаға төленген болады.",
    en: "Confirm the money arrived? The order will be marked paid for the full amount due.",
    uz: "Pul tushganini tasdiqlaysizmi? Buyurtma to'lanadigan butun summaga to'langan bo'ladi.",
  },
  openReceipt: {
    ru: "Открыть чек",
    kk: "Түбіртекті ашу",
    en: "Open receipt",
    uz: "Chekni ochish",
  },
  receiptMissing: {
    ru: "Файл чека не открылся. Попросите покупателя прислать чек ещё раз.",
    kk: "Түбіртек файлы ашылмады. Сатып алушыдан түбіртекті қайта жіберуді сұраңыз.",
    en: "The receipt file didn't open. Ask the buyer to send the receipt again.",
    uz: "Chek fayli ochilmadi. Xaridordan chekni qayta yuborishini so'rang.",
  },
  already: {
    ru: "Это дело уже решено.",
    kk: "Бұл іс шешіліп қойған.",
    en: "This case is already resolved.",
    uz: "Bu ish allaqachon hal qilingan.",
  },
  nothingDue: {
    ru: "По заказу нечего доплачивать — закройте дело.",
    kk: "Тапсырыс бойынша төлейтін ештеңе жоқ — істі жабыңыз.",
    en: "Nothing is due on this order — close the case.",
    uz: "Buyurtma bo'yicha to'lanadigan narsa yo'q — ishni yoping.",
  },
  retryQueued: {
    ru: "Отправим снова в ближайшие минуты. Дело закроется, когда материал дойдёт.",
    kk: "Жақын минуттарда қайта жібереміз. Материал жеткенде іс жабылады.",
    en: "We'll send it again within minutes. The case closes once the item arrives.",
    uz: "Yaqin daqiqalarda qayta yuboramiz. Material yetib borganda ish yopiladi.",
  },
  noAccess: {
    ru: "Доступ по этому делу уже закрыт — отправлять нечего.",
    kk: "Бұл іс бойынша қолжетімділік жабылған — жіберетін ештеңе жоқ.",
    en: "Access for this case is already closed — there's nothing to send.",
    uz: "Bu ish bo'yicha kirish yopilgan — yuboradigan narsa yo'q.",
  },
  reasonRequired: {
    ru: "Напишите причину.",
    kk: "Себебін жазыңыз.",
    en: "Please write a reason.",
    uz: "Sababini yozing.",
  },
  offerPick: {
    ru: "Отправить товар в чат…",
    kk: "Чатқа тауар жіберу…",
    en: "Send a product to the chat…",
    uz: "Chatga mahsulot yuborish…",
  },
  offerSend: { ru: "Отправить", kk: "Жіберу", en: "Send", uz: "Yuborish" },
  offerQueued: {
    ru: "Карточка с «Купить» уйдёт покупателю в течение минуты.",
    kk: "«Сатып алу» батырмасы бар карточка сатып алушыға бір минут ішінде жіберіледі.",
    en: "The card with “Buy” will reach the buyer within a minute.",
    uz: "«Sotib olish» tugmali kartochka xaridorga bir daqiqa ichida yuboriladi.",
  },
  offerClosed: {
    ru: "Разговор уже закрыт или в нём нет покупателя.",
    kk: "Сөйлесу жабылған немесе онда сатып алушы жоқ.",
    en: "The conversation is closed or has no buyer.",
    uz: "Suhbat yopilgan yoki unda xaridor yo'q.",
  },
  offerNoProduct: {
    ru: "Этот товар не продаётся — выберите активный.",
    kk: "Бұл тауар сатылмайды — белсендісін таңдаңыз.",
    en: "This product isn't on sale — pick an active one.",
    uz: "Bu mahsulot sotilmaydi — faolini tanlang.",
  },
  quickPick: {
    ru: "Быстрый ответ…",
    kk: "Жылдам жауап…",
    en: "Quick reply…",
    uz: "Tezkor javob…",
  },
  trackSend: {
    ru: "Отправить покупателю",
    kk: "Сатып алушыға жіберу",
    en: "Send to buyer",
    uz: "Xaridorga yuborish",
  },
  trackSent: {
    ru: "Трек-номер отправлен покупателю",
    kk: "Трек-нөмір сатып алушыға жіберілді",
    en: "Tracking number sent to the buyer",
    uz: "Trek-raqam xaridorga yuborildi",
  },
  trackAlready: {
    ru: "Этот номер покупатель уже получил",
    kk: "Бұл нөмірді сатып алушы алған",
    en: "The buyer already has this number",
    uz: "Xaridor bu raqamni allaqachon olgan",
  },
  trackBad: {
    ru: "Не похоже на трек-номер: 6–30 букв и цифр или ссылка https://",
    kk: "Трек-нөмірге ұқсамайды: 6–30 әріп пен сан немесе https:// сілтеме",
    en: "Doesn't look like a tracking number: 6–30 letters and digits or an https:// link",
    uz: "Trek-raqamga o'xshamaydi: 6–30 harf va raqam yoki https:// havola",
  },
  deskReply: {
    ru: "Ответить своим текстом",
    kk: "Өз сөзіңізбен жауап беру",
    en: "Reply in your own words",
    uz: "O'z so'zingiz bilan javob bering",
  },
  deskSend: { ru: "Отправить", kk: "Жіберу", en: "Send", uz: "Yuborish" },
} satisfies Record<string, Record<SellerLang, string>>;
