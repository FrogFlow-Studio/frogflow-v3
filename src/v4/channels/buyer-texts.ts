/**
 * Один словарь покупателя v4 (разбор 06.12: 22.2, 33.1, 33.5, 33.6). Всё, что
 * покупатель читает в чате, в кабинете и в сообщениях бота, — здесь, по экранам.
 * Модули берут строки отсюда и сами фраз не объявляют (buyer-texts.test.ts):
 * переводчик правит один файл и видит соседние экраны. Панель продавца —
 * свой словарь (`screens/panel-texts.ts`): там «Каталог» — раздел, а не кнопка.
 */
import type { PromoRefusal } from "../core/promo";
import type { Phrase } from "./checkout-card";

type Lang = "ru" | "kk" | "en" | "uz";
type L = Readonly<Record<Lang, string>>;

/**
 * Покупатель написал, а модель на стоянке. Имя — магазина. Фраза не говорит,
 * что помощник уже ответил или думает: продавцу передано, и он ответит здесь.
 */
export function parkedBuyerStep(lang: Lang, shopName: string): string {
  const shop = shopName.trim();
  if (!shop) return "";
  const line: L = {
    ru: `Я помощник магазина «${shop}». Модель ещё не подключена и не отвечает. Продавец ответит здесь.`,
    kk: `Мен «${shop}» дүкенінің көмекшісімін. Модель әлі қосылмаған және жауап бермейді. Сатушы осы жерде жауап береді.`,
    en: `I'm the assistant of the shop “${shop}”. The model isn't connected yet and doesn't reply. The seller will reply here.`,
    uz: `Men «${shop}» do'konining yordamchisiman. Model hali ulanmagan va javob bermaydi. Sotuvchi shu yerda javob beradi.`,
  };
  return line[lang];
}

export const BUY: L = { ru: "Купить", kk: "Сатып алу", en: "Buy", uz: "Sotib olish" };
export const BACK: L = { ru: "Назад", kk: "Артқа", en: "Back", uz: "Orqaga" };
export const OPEN: L = { ru: "Открыть", kk: "Ашу", en: "Open", uz: "Ochish" };
export const HUMAN: L = { ru: "Человек", kk: "Адам", en: "Person", uz: "Odam" };
export const CATALOG: L = { ru: "Каталог", kk: "Каталог", en: "Catalog", uz: "Katalog" };
/** Общая корзина чата и Mini App (115). */
export const BASKET: L = { ru: "Корзина", kk: "Себет", en: "Cart", uz: "Savat" };
export const PAID: L = { ru: "Оплачено", kk: "Төленді", en: "Paid", uz: "To'landi" };
export const UNPAID: L = { ru: "Не оплачено", kk: "Төленбеген", en: "Unpaid", uz: "To'lanmagan" };
export const DEPOSIT: L = {
  ru: "Задаток",
  kk: "Алдын ала төлем",
  en: "Deposit",
  uz: "Oldindan to'lov",
};

/** Все общие фразы — для проверки, что их больше нигде не объявляют заново. */
export const PHRASES = { BUY, BACK, OPEN, HUMAN, CATALOG, PAID, UNPAID, DEPOSIT } as const;

/** Карточки магазина в чате (channels/card.ts). */
export const CARD_TEXTS = {
  TOTAL: { ru: "Итого", kk: "Барлығы", en: "Total", uz: "Jami" } satisfies L,
  MANY: {
    ru: "Несколько товаров — напишите номера через запятую: 1, 3",
    kk: "Бірнеше тауар — нөмірлерін үтір арқылы жазыңыз: 1, 3",
    en: "Several items — write their numbers separated by commas: 1, 3",
    uz: "Bir nechta mahsulot — raqamlarini vergul bilan yozing: 1, 3",
  } satisfies L,
  NEXT: { ru: "Дальше", kk: "Келесі", en: "Next", uz: "Keyingi" } satisfies L,
  /** Категории каталога (153). */
  CATS_HEAD: {
    ru: "Выберите раздел:",
    kk: "Бөлімді таңдаңыз:",
    en: "Choose a section:",
    uz: "Bo'limni tanlang:",
  } satisfies L,
  CATS_REST: {
    ru: "Другие товары",
    kk: "Басқа тауарлар",
    en: "Other items",
    uz: "Boshqa mahsulotlar",
  } satisfies L,
  CATS_UP: {
    ru: "⬅️ Разделы",
    kk: "⬅️ Бөлімдер",
    en: "⬅️ Sections",
    uz: "⬅️ Bo'limlar",
  } satisfies L,
  VOICE: {
    ru: "Голос заказ не оформляет. Нажмите кнопку или напишите адрес.",
    kk: "Дауыс тапсырыс жасамайды. Батырманы басыңыз немесе мекенжай жазыңыз.",
    en: "A voice note does not place an order. Press a button or write the address.",
    uz: "Ovozli xabar buyurtma qilmaydi. Tugmani bosing yoki manzil yozing.",
  } satisfies L,
  CANCEL: {
    ru: "Отменить заказ",
    kk: "Тапсырысты болдырмау",
    en: "Cancel order",
    uz: "Buyurtmani bekor qilish",
  } satisfies L,
  CANCELLED: {
    ru: "Заказ отменён",
    kk: "Тапсырыс болдырылмады",
    en: "Order cancelled",
    uz: "Buyurtma bekor qilindi",
  } satisfies L,
  RECEIPT: {
    ru: "Я оплатил — прислать чек",
    kk: "Мен төледім — чек жіберу",
    en: "I paid — send receipt",
    uz: "To'ladim — chek yuborish",
  } satisfies L,
  PAY_NOW: { ru: "Оплатить", kk: "Төлеу", en: "Pay", uz: "To'lash" } satisfies L,
  DETAILS: {
    ru: "Реквизиты для перевода",
    kk: "Аударым деректемелері",
    en: "Transfer details",
    uz: "O'tkazma rekvizitlari",
  } satisfies L,
  SEND_PHOTO: {
    ru: "Пришлите фото или скриншот чека сюда, в этот чат.",
    kk: "Чектің фотосын немесе скриншотын осы чатқа жіберіңіз.",
    en: "Send a photo or screenshot of the receipt here, in this chat.",
    uz: "Chek rasmini yoki skrinshotini shu chatga yuboring.",
  } satisfies L,
  CHECKING: {
    ru: "Чек у продавца на проверке. Напишем, как только он решит.",
    kk: "Чек сатушыда тексерілуде. Шешім шыққанда жазамыз.",
    en: "The seller is checking your receipt. We'll write as soon as they decide.",
    uz: "Chek sotuvchida tekshirilmoqda. Qaror chiqishi bilan yozamiz.",
  } satisfies L,
  /** «Чек получен — кто проверит» (171), как v3 delivery.proof_eta; {who} — имя или «Продавец». */
  PROOF_ETA: {
    ru: "✅ Чек получен. {who} проверит его и подтвердит заказ. Как только чек проверят, бот сразу напишет сюда — ничего больше делать не нужно.",
    kk: "✅ Чек алынды. {who} оны тексеріп, тапсырысты растайды. Чек тексерілісімен бот осында бірден жазады — басқа ештеңе істеудің қажеті жоқ.",
    en: "✅ Receipt received. {who} will check it and confirm the order. As soon as it is checked, the bot will message you here — nothing else to do.",
    uz: "✅ Chek qabul qilindi. {who} uni tekshirib, buyurtmani tasdiqlaydi. Chek tekshirilishi bilan bot shu yerga darhol yozadi — boshqa hech narsa qilish shart emas.",
  } satisfies L,
  PROOF_SELLER: {
    ru: "Продавец",
    kk: "Сатушы",
    en: "The seller",
    uz: "Sotuvchi",
  } satisfies L,
  REJECTED: {
    ru: "Чек не принят",
    kk: "Чек қабылданбады",
    en: "Receipt not accepted",
    uz: "Chek qabul qilinmadi",
  } satisfies L,
  PROMO_BTN: { ru: "Промокод", kk: "Промокод", en: "Promo code", uz: "Promokod" } satisfies L,
  PROMO_ASK: {
    ru: "Напишите промокод одним сообщением.",
    kk: "Промокодты бір хабарламамен жазыңыз.",
    en: "Type the promo code in one message.",
    uz: "Promokodni bitta xabarda yozing.",
  } satisfies L,
  PROMO_LINE: { ru: "Промокод", kk: "Промокод", en: "Promo code", uz: "Promokod" } satisfies L,
  POINTS_LINE: {
    ru: "Списано баллов",
    kk: "Есептен шығарылған бонус",
    en: "Points used",
    uz: "Ishlatilgan ballar",
  } satisfies L,
  POINTS_BALANCE: {
    ru: "Ваши баллы",
    kk: "Сіздің бонустарыңыз",
    en: "Your points",
    uz: "Sizning ballaringiz",
  } satisfies L,
  /** {n} — баллы, {sum} — скидка в валюте заказа. */
  POINTS_BTN: {
    ru: "Списать {n} баллов (−{sum})",
    kk: "{n} бонусты жұмсау (−{sum})",
    en: "Use {n} points (−{sum})",
    uz: "{n} ballni ishlatish (−{sum})",
  } satisfies L,
  /** «Все языки» (165): {n} — сколько языков, {sum} — доплата в валюте заказа. */
  ALL_LANGS_BTN: {
    ru: "Все языки ×{n} (+{sum})",
    kk: "Барлық тілдер ×{n} (+{sum})",
    en: "All languages ×{n} (+{sum})",
    uz: "Barcha tillar ×{n} (+{sum})",
  } satisfies L,
  ALL_LANGS_OFF_BTN: {
    ru: "Только один язык (−{sum})",
    kk: "Тек бір тіл (−{sum})",
    en: "One language only (−{sum})",
    uz: "Faqat bitta til (−{sum})",
  } satisfies L,
  /** Строка в карточке заказа, когда выбраны все языки: {langs} — коды языков. */
  ALL_LANGS_LINE: {
    ru: "Файлы на всех языках: {langs}",
    kk: "Барлық тілдегі файлдар: {langs}",
    en: "Files in all languages: {langs}",
    uz: "Barcha tillardagi fayllar: {langs}",
  } satisfies L,
  PROMO_REFUSED: {
    not_found: {
      ru: "Такого промокода нет.",
      kk: "Мұндай промокод жоқ.",
      en: "There is no such promo code.",
      uz: "Bunday promokod yo'q.",
    },
    expired: {
      ru: "Срок промокода закончился.",
      kk: "Промокодтың мерзімі аяқталды.",
      en: "This promo code has expired.",
      uz: "Promokod muddati tugagan.",
    },
    exhausted: {
      ru: "Промокод уже использован максимальное число раз.",
      kk: "Промокод ең көп рет қолданылып қойған.",
      en: "This promo code has reached its usage limit.",
      uz: "Promokod eng ko'p marta ishlatib bo'lingan.",
    },
    used: {
      ru: "Вы уже использовали этот промокод.",
      kk: "Сіз бұл промокодты қолданып қойғансыз.",
      en: "You have already used this promo code.",
      uz: "Siz bu promokodni allaqachon ishlatgansiz.",
    },
    currency: {
      ru: "Промокод не подходит к валюте заказа.",
      kk: "Промокод тапсырыс валютасына сәйкес келмейді.",
      en: "This promo code doesn't match the order currency.",
      uz: "Promokod buyurtma valyutasiga mos emas.",
    },
    already: {
      ru: "К заказу уже применён промокод.",
      kk: "Тапсырысқа промокод қолданылып қойған.",
      en: "A promo code is already applied to this order.",
      uz: "Buyurtmaga promokod allaqachon qo'llangan.",
    },
    locked: {
      ru: "Промокод можно ввести только до оплаты.",
      kk: "Промокодты тек төлемге дейін енгізуге болады.",
      en: "A promo code can only be entered before payment.",
      uz: "Promokodni faqat to'lovdan oldin kiritish mumkin.",
    },
    zero: {
      ru: "Промокод не даёт скидки на этот заказ.",
      kk: "Промокод бұл тапсырысқа жеңілдік бермейді.",
      en: "This promo code gives no discount on this order.",
      uz: "Promokod bu buyurtmaga chegirma bermaydi.",
    },
  } satisfies Record<PromoRefusal, L>,
  LINK_FAILED: {
    ru: "Ссылку на оплату сейчас выдать не получилось. Нажмите «Человек» — продавец поможет.",
    kk: "Төлем сілтемесін қазір беру мүмкін болмады. «Адам» батырмасын басыңыз — сатушы көмектеседі.",
    en: "Couldn't get a payment link right now. Press “Person” and the seller will help.",
    uz: "Hozir to'lov havolasini berib bo'lmadi. «Odam» tugmasini bosing — sotuvchi yordam beradi.",
  } satisfies L,
  OVER: { ru: "Переплата", kk: "Артық төлем", en: "Overpaid", uz: "Ortiqcha to'lov" } satisfies L,
  /** Задаток сейчас (135): правило магазина для физического товара. */
  PAY_NOW_PART: {
    ru: "Сейчас — задаток",
    kk: "Қазір — алдын ала төлем",
    en: "Pay now (deposit)",
    uz: "Hozir — oldindan to'lov",
  } satisfies L,
  /** Оплата при получении (135): ссылки и чека нет, продавец примет деньги при выдаче. */
  ON_RECEIPT: {
    ru: "Оплата при получении",
    kk: "Алған кезде төлеу",
    en: "Pay on delivery",
    uz: "Olganda to'lash",
  } satisfies L,
  DUE: {
    ru: "Осталось оплатить",
    kk: "Төлеуге қалды",
    en: "Left to pay",
    uz: "To'lash qoldi",
  } satisfies L,
  OTHER: {
    ru: "Пришло в другой валюте",
    kk: "Басқа валютада келді",
    en: "Arrived in another currency",
    uz: "Boshqa valyutada keldi",
  } satisfies L,
  STEP: {
    accepted: { ru: "Принят", kk: "Қабылданды", en: "Accepted", uz: "Qabul qilindi" },
    working: { ru: "В работе", kk: "Жұмыста", en: "In progress", uz: "Ishlanmoqda" },
    ready: { ru: "Готов", kk: "Дайын", en: "Ready", uz: "Tayyor" },
    handed: { ru: "Передан", kk: "Тапсырылды", en: "Handed over", uz: "Topshirildi" },
  } as Record<string, L>,
  PREORDER: {
    ru: "Предзаказ: отправка с {date}",
    kk: "Алдын ала тапсырыс: жөнелту {date} бастап",
    en: "Pre-order: ships from {date}",
    uz: "Oldindan buyurtma: jo'natish {date} dan",
  } satisfies L,
  PREORDER_NO_DATE: {
    ru: "Предзаказ: срок отправки уточним",
    kk: "Алдын ала тапсырыс: жөнелту мерзімін нақтылаймыз",
    en: "Pre-order: we will confirm the shipping date",
    uz: "Oldindan buyurtma: jo'natish muddatini aniqlaymiz",
  } satisfies L,
  SOLD_OUT: {
    ru: "Нет в наличии",
    kk: "Қоймада жоқ",
    en: "Out of stock",
    uz: "Mavjud emas",
  } satisfies L,
  RATING: {
    ru: "Оценка {avg} из 5 ({count})",
    kk: "Баға 5-тен {avg} ({count})",
    en: "Rated {avg} of 5 ({count})",
    uz: "Baho 5 dan {avg} ({count})",
  } satisfies L,
  IN_BUNDLE: {
    ru: "В наборе",
    kk: "Жинақта",
    en: "In the bundle",
    uz: "To'plamda",
  } satisfies L,
  WITH_IT: {
    ru: "С этим берут",
    kk: "Мұнымен бірге алады",
    en: "Often bought with it",
    uz: "Bu bilan birga olishadi",
  } satisfies L,
  FOUND: { ru: "Нашлось:", kk: "Табылды:", en: "Found:", uz: "Topildi:" } satisfies L,
  GW: {
    entered: {
      ru: "Вы участвуете в розыгрыше «{title}». Приз: {prize}. Итоги — после {date}, победителю придёт сообщение здесь.",
      kk: "Сіз «{title}» ұтыс ойынына қатысып жатырсыз. Жүлде: {prize}. Қорытынды — {date} кейін, жеңімпазға осында хабарлама келеді.",
      en: "You're in the giveaway “{title}”. Prize: {prize}. Results after {date}; the winner will get a message here.",
      uz: "Siz «{title}» o'yinida qatnashyapsiz. Sovg'a: {prize}. Natijalar {date} dan keyin, g'olibga shu yerda xabar keladi.",
    },
    already: {
      ru: "Вы уже участвуете в розыгрыше «{title}». Итоги — после {date}.",
      kk: "Сіз «{title}» ұтыс ойынына қатысып жатырсыз. Қорытынды — {date} кейін.",
      en: "You're already in the giveaway “{title}”. Results after {date}.",
      uz: "Siz «{title}» o'yinida allaqachon qatnashyapsiz. Natijalar {date} dan keyin.",
    },
    closed: {
      ru: "Приём участников в розыгрыше «{title}» закрыт.",
      kk: "«{title}» ұтыс ойынына қатысушыларды қабылдау жабық.",
      en: "Entries for the giveaway “{title}” are closed.",
      uz: "«{title}» o'yiniga qatnashchilarni qabul qilish yopilgan.",
    },
    blocked: {
      ru: "Участие в этом розыгрыше вам недоступно.",
      kk: "Бұл ұтыс ойынына қатысу сізге қолжетімсіз.",
      en: "You can't enter this giveaway.",
      uz: "Bu o'yinda qatnashish siz uchun mavjud emas.",
    },
    not_found: {
      ru: "Такого розыгрыша нет. Проверьте ссылку.",
      kk: "Мұндай ұтыс ойыны жоқ. Сілтемені тексеріңіз.",
      en: "There's no such giveaway. Check the link.",
      uz: "Bunday o'yin yo'q. Havolani tekshiring.",
    },
  } satisfies Record<"entered" | "already" | "closed" | "blocked" | "not_found", L>,
  GW_TERMS: { ru: "Условия", kk: "Шарттар", en: "Conditions", uz: "Shartlar" } satisfies L,
  CHOOSE_VARIANT: {
    ru: "Выберите вариант:",
    kk: "Нұсқаны таңдаңыз:",
    en: "Choose an option:",
    uz: "Variantni tanlang:",
  } satisfies L,
  GW_LOCALE: { ru: "ru-RU", kk: "kk-KZ", en: "en-GB", uz: "uz-UZ" } satisfies L,
};

/** Оформление нажатиями (channels/checkout-card.ts). */
export const CHECKOUT_TEXTS = {
  LANG_LABEL: {
    ru: "Русский",
    kk: "Қазақша",
    en: "English",
    uz: "O'zbekcha",
  } satisfies Record<Lang, string>,
  TEXT: {
    ru: {
      lang: "Язык",
      country: "Страна",
      pay: "Оплата",
      get: "Получение",
      pickup: "Самовывоз",
      delivery: "Доставка",
      date: "Дата",
      zone: "Зона",
      address: "Напишите адрес доставки одним сообщением.",
      phone: "Напишите телефон для курьера.",
      phoneBad: "Не похоже на номер. Напишите телефон цифрами, например +7 701 123 45 67.",
      dateBad: "Этой даты нет в списке. Выберите дату из списка или напишите её так: 24.12.",
      note: "Пожелание к букету? Напишите его или нажмите «Без пожелания».",
      noNote: "Без пожелания",
      urgent: "Когда",
      today: "Сегодня",
      later: "К дате",
      slot: "Время",
      morning: "Утро",
      day: "День",
      evening: "Вечер",
      human: HUMAN.ru,
      back: BACK.ru,
      done: "Дальше к оплате",
    },
    kk: {
      lang: "Тіл",
      country: "Ел",
      pay: "Төлем",
      get: "Алу",
      pickup: "Алып кету",
      delivery: "Жеткізу",
      date: "Күні",
      zone: "Аймақ",
      address: "Жеткізу мекенжайын бір хабарламамен жазыңыз.",
      phone: "Курьерге арналған телефон нөмірін жазыңыз.",
      phoneBad: "Нөмірге ұқсамайды. Телефонды цифрмен жазыңыз, мысалы +7 701 123 45 67.",
      dateBad: "Бұл күн тізімде жоқ. Тізімнен таңдаңыз немесе былай жазыңыз: 24.12.",
      note: "Гүл шоғына тілегіңіз бар ма? Жазыңыз немесе «Тілексіз» батырмасын басыңыз.",
      noNote: "Тілексіз",
      urgent: "Қашан",
      today: "Бүгін",
      later: "Күнге",
      slot: "Уақыт",
      morning: "Таң",
      day: "Күн",
      evening: "Кеш",
      human: HUMAN.kk,
      back: BACK.kk,
      done: "Төлемге",
    },
    en: {
      lang: "Language",
      country: "Country",
      pay: "Payment",
      get: "Handover",
      pickup: "Pickup",
      delivery: "Delivery",
      date: "Date",
      zone: "Zone",
      address: "Send the delivery address in one message.",
      phone: "Send a phone number for the courier.",
      phoneBad: "That doesn’t look like a number. Send the phone in digits, e.g. +7 701 123 45 67.",
      dateBad: "That date isn’t on the list. Pick one from the list or write it like 24.12.",
      note: "Any note for the bouquet? Write it or tap “No note”.",
      noNote: "No note",
      urgent: "When",
      today: "Today",
      later: "On a date",
      slot: "Time",
      morning: "Morning",
      day: "Day",
      evening: "Evening",
      human: HUMAN.en,
      back: BACK.en,
      done: "Continue to payment",
    },
    uz: {
      lang: "Til",
      country: "Mamlakat",
      pay: "To'lov",
      get: "Olish",
      pickup: "Olib ketish",
      delivery: "Yetkazish",
      date: "Sana",
      zone: "Hudud",
      address: "Yetkazish manzilini bitta xabarda yozing.",
      phone: "Kuryer uchun telefon raqamini yozing.",
      phoneBad: "Raqamga o'xshamaydi. Telefonni raqamlarda yozing, masalan +7 701 123 45 67.",
      dateBad: "Bu sana ro'yxatda yo'q. Ro'yxatdan tanlang yoki shunday yozing: 24.12.",
      note: "Guldastaga tilagingiz bormi? Yozing yoki pastdagi tugmani bosing.",
      noNote: "Tilaksiz",
      urgent: "Qachon",
      today: "Bugun",
      later: "Sanaga",
      slot: "Vaqt",
      morning: "Ertalab",
      day: "Kun",
      evening: "Kechqurun",
      human: HUMAN.uz,
      back: BACK.uz,
      done: "To'lovga",
    },
  } satisfies Record<Lang, Phrase>,
};

/** Уроки в чате (channels/lessons-chat.ts). */
export const LESSON_CHAT_TEXTS = {
  MINE: {
    ru: "Ваши уроки",
    kk: "Сіздің сабақтарыңыз",
    en: "Your lessons",
    uz: "Darslaringiz",
  } satisfies L,
  NONE: {
    ru: "Курсов с открытым доступом у вас пока нет. Вот каталог:",
    kk: "Сізде әзірге қолжетімді курс жоқ. Міне, каталог:",
    en: "You don't have any courses with access yet. Here is the catalog:",
    uz: "Sizda hali ochiq kurs yo'q. Mana katalog:",
  } satisfies L,
  OPENS: { ru: "откроется", kk: "ашылады", en: "opens", uz: "ochiladi" } satisfies L,
  DONE_MARK: { ru: "пройден", kk: "өтілді", en: "done", uz: "o'tildi" } satisfies L,
  MATERIAL: {
    ru: "Открыть материал",
    kk: "Материалды ашу",
    en: "Open material",
    uz: "Materialni ochish",
  } satisfies L,
  DONE_BTN: { ru: "Пройдено", kk: "Өттім", en: "Done", uz: "O'tdim" } satisfies L,
  ALL: {
    ru: "Все уроки",
    kk: "Барлық сабақтар",
    en: "All lessons",
    uz: "Barcha darslar",
  } satisfies L,
  MARKED: {
    ru: "Отметили: урок пройден.",
    kk: "Белгіледік: сабақ өтілді.",
    en: "Marked: lesson done.",
    uz: "Belgiladik: dars o'tildi.",
  } satisfies L,
  CLOSED_YET: {
    ru: "Урок ещё не открылся, откроется {date}.",
    kk: "Сабақ әлі ашылмады, {date} ашылады.",
    en: "This lesson isn't open yet, it opens on {date}.",
    uz: "Dars hali ochilmagan, {date} ochiladi.",
  } satisfies L,
  NO_ACCESS: {
    ru: "Доступа к этому уроку нет. Напишите «уроки», чтобы увидеть свои.",
    kk: "Бұл сабаққа қолжетімділік жоқ. Өз сабақтарыңызды көру үшін «сабақтар» деп жазыңыз.",
    en: "You don't have access to this lesson. Write “lessons” to see yours.",
    uz: "Bu darsga ruxsat yo'q. O'z darslaringizni ko'rish uchun «darslar» deb yozing.",
  } satisfies L,
  OPENED: {
    ru: "Урок открыт",
    kk: "Сабақ ашылды",
    en: "Lesson is open",
    uz: "Dars ochildi",
  } satisfies L,
  AHEAD: {
    ru: "Предыдущий урок ещё не отмечен — к нему можно вернуться в списке уроков.",
    kk: "Алдыңғы сабақ әлі белгіленбеген — оған сабақтар тізімінен қайта оралуға болады.",
    en: "The previous lesson isn't marked yet — you can go back to it from the lesson list.",
    uz: "Oldingi dars hali belgilanmagan — unga darslar ro'yxatidan qaytish mumkin.",
  } satisfies L,
  NO_TEXT: {
    ru: "Материал урока пришлёт продавец.",
    kk: "Сабақ материалын сатушы жібереді.",
    en: "The seller will send the lesson material.",
    uz: "Dars materialini sotuvchi yuboradi.",
  } satisfies L,
  REST: {
    ru: "Текст длиннее сообщения. Полностью урок — в кабинете.",
    kk: "Мәтін хабарламадан ұзын. Сабақтың толық нұсқасы — кабинетте.",
    en: "The text is longer than a message. The full lesson is in your cabinet.",
    uz: "Matn xabardan uzun. Darsning to'liq matni — kabinetda.",
  } satisfies L,
  FULL: {
    ru: "Полный текст",
    kk: "Толық мәтін",
    en: "Full text",
    uz: "To'liq matn",
  } satisfies L,
};

/** Ответы бота без модели (seller/texts.ts). */
export const REPLY_TEXTS = {
  /** Без модели (лимит ИИ или модель не ответила), товары нашлись. */
  found: {
    ru: "Вот что нашлось. Нажмите «Купить» под нужным товаром, а на вопросы ответит продавец.",
    kk: "Міне, табылғаны. Керек тауардың астындағы «Сатып алу» батырмасын басыңыз, сұрақтарға сатушы жауап береді.",
    en: "Here is what I found. Tap “Buy” under the item you need; the seller will answer any questions.",
    uz: "Mana topilganlar. Kerakli mahsulot ostidagi «Sotib olish» tugmasini bosing, savollarga sotuvchi javob beradi.",
  },
  /** Без модели, товар не нашёлся. */
  hold: {
    ru: "Спасибо за сообщение! Продавец ответит вам в рабочее время.",
    kk: "Хабарламаңызға рахмет! Сатушы жұмыс уақытында жауап береді.",
    en: "Thank you for your message! The seller will reply during working hours.",
    uz: "Xabaringiz uchun rahmat! Sotuvchi ish vaqtida javob beradi.",
  },
  /** Передали продавцу (простой ответ или проверка не прошла). */
  handedOff: {
    ru: "Передал ваш вопрос продавцу — он ответит здесь же.",
    kk: "Сұрағыңызды сатушыға жібердім — ол осы жерде жауап береді.",
    en: "I’ve passed your question to the seller — they will reply here.",
    uz: "Savolingizni sotuvchiga yubordim — u shu yerda javob beradi.",
  },
  /** Модель показала кнопку без текста (G01). */
  tapBuy: {
    ru: "Нажмите «Купить» под сообщением.",
    kk: "Хабарлама астындағы «Сатып алу» батырмасын басыңыз.",
    en: "Tap “Buy” under this message.",
    uz: "Xabar ostidagi «Sotib olish» tugmasini bosing.",
  },
  /** «+» на предложение — заказ (C14). {no} — номер заказа. */
  ordered: {
    ru: "Заказ №{no} оформлен. Как оплатить — в следующем сообщении.",
    kk: "№{no} тапсырыс рәсімделді. Қалай төлеу керегі — келесі хабарламада.",
    en: "Order #{no} is placed. How to pay is in the next message.",
    uz: "№{no} buyurtma rasmiylashtirildi. Qanday to'lash — keyingi xabarda.",
  },
  /** «+» на устаревшее предложение — новая цена и новая кнопка (Д3). */
  newPrice: {
    ru: "Цена обновилась — новая кнопка ниже.",
    kk: "Баға жаңарды — жаңа батырма төменде.",
    en: "The price has been updated — the new button is below.",
    uz: "Narx yangilandi — yangi tugma pastda.",
  },
  /** Голосовое не расшифровалось. */
  voiceUnclear: {
    ru: "Не получилось разобрать голосовое. Напишите, пожалуйста, текстом.",
    kk: "Дауыстық хабарламаны түсіну мүмкін болмады. Мәтінмен жазыңызшы.",
    en: "I couldn’t make out the voice message. Could you please type it?",
    uz: "Ovozli xabarni tushunib bo'lmadi. Iltimos, matn bilan yozing.",
  },
  buy: BUY,
  /** Кнопка одного предложения на несколько товаров. */
  buyAll: {
    ru: "Купить всё",
    kk: "Барлығын сатып алу",
    en: "Buy all",
    uz: "Hammasini sotib olish",
  },
  cabinet: {
    ru: "Ваши покупки",
    kk: "Сатып алғандарыңыз",
    en: "Your purchases",
    uz: "Xaridlaringiz",
  },
} as const satisfies Record<string, Record<Lang, string>>;

/** Сообщения вне разговора: оплата, урок, розыгрыш, напоминания (jobs/notify.ts). */
export const NOTIFY_JOB_TEXTS = {
  T: {
    reminder: { ru: "Напоминание", kk: "Еске салу", en: "Reminder", uz: "Eslatma" },
    order: { ru: "Заказ", kk: "Тапсырыс", en: "Order", uz: "Buyurtma" },
    /** Шаг «Готов»/«Передан» с долгом (135): остаток к оплате. */
    stepDue: {
      ru: "Осталось оплатить: {sum}. Кнопка «Заказ» — оплатить.",
      kk: "Төлеуге қалды: {sum}. «Тапсырыс» батырмасы — төлеу.",
      en: "Left to pay: {sum}. Tap “Order” to pay.",
      uz: "To'lash qoldi: {sum}. «Buyurtma» tugmasi — to'lash.",
    },
    open: {
      ru: "Открыть «Сегодня»",
      kk: "«Бүгін» ашу",
      en: "Open “Today”",
      uz: "«Bugun»ni ochish",
    },
    returned: {
      ru: "Вы не ответили покупателю вовремя — диалог снова ведёт бот",
      kk: "Сатып алушыға уақытында жауап бермедіңіз — диалогты қайтадан бот жүргізеді",
      en: "You didn't reply to the buyer in time — the bot is handling the chat again",
      uz: "Xaridorga o'z vaqtida javob bermadingiz — suhbatni yana bot olib boradi",
    },
    digest: {
      ru: "Сводка за ночь",
      kk: "Түнгі қорытынды",
      en: "Overnight summary",
      uz: "Tungi xulosa",
    },
    clubEnds: {
      ru: "Ваш доступ в клуб заканчивается {date}. Чтобы продлить, напишите нам здесь.",
      kk: "Клубқа қолжетімділігіңіз {date} аяқталады. Ұзарту үшін бізге осында жазыңыз.",
      en: "Your club access ends on {date}. To renew, message us here.",
      uz: "Klubga kirishingiz {date} da tugaydi. Uzaytirish uchun bizga shu yerda yozing.",
    },
    escalated: {
      ru: "Поднято оператору",
      kk: "Операторға жіберілді",
      en: "Escalated to the operator",
      uz: "Operatorga yuborildi",
    },
    sellerSays: { ru: "Продавец", kk: "Сатушы", en: "Seller", uz: "Sotuvchi" },
    undelivered: {
      ru: "Покупателю не ушло уведомление: канала связи нет или текст не собрался. Напишите ему сами.",
      kk: "Сатып алушыға хабарлама кетпеді: байланыс арнасы жоқ немесе мәтін құралмады. Өзіңіз жазыңыз.",
      en: "A notification didn't reach the buyer: no contact channel, or the text couldn't be built. Write to them yourself.",
      uz: "Xaridorga xabarnoma yetmadi: aloqa kanali yo'q yoki matn tuzilmadi. O'zingiz yozing.",
    },
    offerNotSent: {
      ru: "Карточка товара не ушла покупателю или ушла без подтверждения. Проверьте разговор и напишите ему сами.",
      kk: "Тауар карточкасы сатып алушыға кетпеді немесе растаусыз кетті. Сөйлесуді тексеріп, өзіңіз жазыңыз.",
      en: "The product card didn’t reach the buyer, or went without confirmation. Check the chat and write to them yourself.",
      uz: "Mahsulot kartasi xaridorga yetmadi yoki tasdiqsiz ketdi. Suhbatni tekshirib, o'zingiz yozing.",
    },
    funnelBroken: {
      ru: "Воронка «{funnel}»: шаг не сработал — товара в нём нет или он снят с продажи. Покупатель карточку не получил. Проверьте воронку и напишите ему сами.",
      kk: "«{funnel}» воронкасы: қадам орындалмады — онда тауар жоқ немесе сатылымнан алынған. Сатып алушы карточканы алмады. Воронканы тексеріп, өзіңіз жазыңыз.",
      en: "Funnel “{funnel}”: a step didn't run — it has no product, or the product is off sale. The buyer didn't get the card. Check the funnel and write to them yourself.",
      uz: "«{funnel}» voronkasi: qadam ishlamadi — unda mahsulot yo'q yoki sotuvdan olingan. Xaridor kartani olmadi. Voronkani tekshirib, o'zingiz yozing.",
    },
    windowClosed: {
      ru: "Окно 24 часа закрыто — покупателю не написали. Напишите ему сами.",
      kk: "24 сағаттық терезе жабық — сатып алушыға жазбадық. Өзіңіз жазыңыз.",
      en: "The 24-hour window is closed — we didn't message the buyer. Write to them yourself.",
      uz: "24 soatlik oyna yopiq — xaridorga yozmadik. O'zingiz yozing.",
    },
    replyHint: {
      ru: "Ответить покупателю: ответьте на это сообщение (свайп «Ответить»). Разговор — в панели.\nreply:{case}",
      kk: "Сатып алушыға жауап беру: осы хабарламаға жауап беріңіз («Жауап беру» свайпы). Сөйлесу — панельде.\nreply:{case}",
      en: "To reply to the buyer: reply to this message (swipe “Reply”). The conversation is in the panel.\nreply:{case}",
      uz: "Xaridorga javob berish: shu xabarga javob bering («Javob berish» svaypi). Suhbat — panelda.\nreply:{case}",
    },
    receiptAccepted: {
      ru: "Заказ №{no}: чек принят, оплата получена. Спасибо!",
      kk: "№{no} тапсырыс: чек қабылданды, төлем алынды. Рақмет!",
      en: "Order №{no}: receipt accepted, payment received. Thank you!",
      uz: "№{no} buyurtma: chek qabul qilindi, to'lov olindi. Rahmat!",
    },
    receiptRejected: {
      ru: "Заказ №{no}: чек не принят. Причина: {reason}. Пришлите другой чек или нажмите «Человек».",
      kk: "№{no} тапсырыс: чек қабылданбады. Себебі: {reason}. Басқа чек жіберіңіз немесе «Адам» батырмасын басыңыз.",
      en: "Order №{no}: receipt not accepted. Reason: {reason}. Send another receipt or press “Person”.",
      uz: "№{no} buyurtma: chek qabul qilinmadi. Sababi: {reason}. Boshqa chek yuboring yoki «Odam» tugmasini bosing.",
    },
    cartNudge: {
      ru: "🛒 Вы выбрали: {items} — на сумму {total}. Чтобы оформить заказ, нажмите «Купить» на карточке выше или напишите «каталог».",
      kk: "🛒 Сіз таңдадыңыз: {items} — сомасы {total}. Тапсырыс беру үшін жоғарыдағы карточкадағы «Сатып алу» батырмасын басыңыз немесе «каталог» деп жазыңыз.",
      en: "🛒 You picked: {items} — {total} in total. To place the order, press “Buy” on the card above or type “catalog”.",
      uz: "🛒 Siz tanladingiz: {items} — jami {total}. Buyurtma berish uchun yuqoridagi kartochkada «Sotib olish» tugmasini bosing yoki «katalog» deb yozing.",
    },
    studentIdle: {
      ru: "Давно вас не было на курсе «{course}». Следующий урок ждёт: «{lesson}». Продолжим? Если что-то мешает, напишите нам здесь.",
      kk: "«{course}» курсында сізді көптен бері көрмедік. Келесі сабақ күтіп тұр: «{lesson}». Жалғастырамыз ба? Бірдеңе кедергі болса, бізге осында жазыңыз.",
      en: "We haven't seen you in “{course}” for a while. Your next lesson is waiting: “{lesson}”. Shall we continue? If something is in the way, message us here.",
      uz: "«{course}» kursida sizni ancha vaqtdan beri ko'rmadik. Keyingi dars kutmoqda: «{lesson}». Davom etamizmi? Biror narsa xalaqit bersa, bizga shu yerda yozing.",
    },
    studentIdleSeller: {
      ru: "Ученик не занимается {days} дн.: {name}, курс «{course}» (напоминание ему отправлено)",
      kk: "Оқушы {days} күн оқымай жүр: {name}, «{course}» курсы (оған еске салу жіберілді)",
      en: "Student inactive for {days} days: {name}, course “{course}” (reminder sent to them)",
      uz: "O'quvchi {days} kundan beri shug'ullanmayapti: {name}, «{course}» kursi (unga eslatma yuborildi)",
    },
    liveDay: {
      ru: "Эфир «{live}» курса «{course}» — {at}. Расписание — по кнопке «Эфиры» или слову «эфиры».",
      kk: "«{course}» курсының «{live}» эфирі — {at}. Кесте — «Эфирлер» батырмасында немесе «эфирлер» сөзімен.",
      en: "Live session “{live}” of “{course}” — {at}. Schedule: the “Live sessions” button or the word “live”.",
      uz: "«{course}» kursining «{live}» efiri — {at}. Jadval — «Efirlar» tugmasi yoki «efirlar» so'zi orqali.",
    },
    liveHour: {
      ru: "Через час эфир «{live}» курса «{course}», начало в {at}. Ссылка откроется за 15 минут до начала — по кнопке «Эфиры».",
      kk: "Бір сағаттан кейін «{course}» курсының «{live}» эфирі, басталуы {at}. Сілтеме басталуға 15 минут қалғанда ашылады — «Эфирлер» батырмасында.",
      en: "In one hour: live session “{live}” of “{course}”, starting {at}. The link opens 15 minutes before the start — the “Live sessions” button.",
      uz: "Bir soatdan keyin «{course}» kursining «{live}» efiri, boshlanishi {at}. Havola boshlanishidan 15 daqiqa oldin ochiladi — «Efirlar» tugmasi orqali.",
    },
    liveRec: {
      ru: "Запись эфира «{live}» курса «{course}» готова — по кнопке «Эфиры».",
      kk: "«{course}» курсының «{live}» эфирінің жазбасы дайын — «Эфирлер» батырмасында.",
      en: "The recording of “{live}” from “{course}” is ready — the “Live sessions” button.",
      uz: "«{course}» kursining «{live}» efiri yozuvi tayyor — «Efirlar» tugmasi orqali.",
    },
    livesBtn: { ru: "📅 Эфиры", kk: "📅 Эфирлер", en: "📅 Live sessions", uz: "📅 Efirlar" },
    lessonOpen: {
      ru: "Открылся урок «{lesson}» курса «{course}». Напишите «уроки», и бот откроет его здесь. Если будут вопросы, напишите нам.",
      kk: "«{course}» курсының «{lesson}» сабағы ашылды. «сабақтар» деп жазыңыз, бот оны осында ашады. Сұрақ болса, бізге жазыңыз.",
      en: "Lesson “{lesson}” of “{course}” is now open. Write “lessons” and the bot will open it here. If you have questions, message us.",
      uz: "«{course}» kursining «{lesson}» darsi ochildi. «darslar» deb yozing, bot uni shu yerda ochadi. Savollar bo'lsa, bizga yozing.",
    },
    renewRemind: {
      ru: "Пора продлить «{title}»: прошло {days} дн. с прошлой покупки. Нажмите «Продлить», чтобы оформить снова.",
      kk: "«{title}» ұзартатын уақыт келді: соңғы сатып алудан {days} күн өтті. Қайта рәсімдеу үшін «Ұзарту» басыңыз.",
      en: "Time to renew “{title}”: {days} days since your last purchase. Tap “Renew” to order again.",
      uz: "«{title}»ni uzaytirish vaqti keldi: oxirgi xariddan {days} kun o'tdi. Qayta rasmiylashtirish uchun «Uzaytirish»ni bosing.",
    },
    reviewAsk: {
      ru: "Как вам «{title}»? Оцените, пожалуйста, от 1 до 5 — это займёт секунду.",
      kk: "«{title}» ұнады ма? 1-ден 5-ке дейін бағалаңызшы — бір секунд қана.",
      en: "How do you like “{title}”? Please rate it from 1 to 5 — it takes a second.",
      uz: "«{title}» sizga yoqdimi? Iltimos, 1 dan 5 gacha baholang — bir soniya oladi.",
    },
    winbackBtn: CATALOG,
    // «Отписаться» под рекламой (149).
    unsubBtn: {
      ru: "🔕 Отписаться",
      kk: "🔕 Жазылымнан шығу",
      en: "🔕 Unsubscribe",
      uz: "🔕 Obunadan chiqish",
    },
    // «Позвать покупателей» и «Акция кончается завтра» (144), как в v3 core/offers/texts.
    offerAnnounce: {
      ru: "🔥 Акция: «{what}» — {discount} до {until}. Загляните в каталог!",
      kk: "🔥 Акция: «{what}» — {discount}, {until} дейін. Каталогқа кіріңіз!",
      en: "🔥 Sale: “{what}” — {discount} until {until}. Take a look at the catalog!",
      uz: "🔥 Aksiya: «{what}» — {discount}, {until} gacha. Katalogga kiring!",
    },
    offerRemind: {
      ru: "⏰ Акция заканчивается {day}: «{what}» — {discount}, до {until}. Успейте заказать!",
      kk: "⏰ Акция {day} аяқталады: «{what}» — {discount}, {until} дейін. Үлгеріп тапсырыс беріңіз!",
      en: "⏰ The sale ends {day}: “{what}” — {discount}, until {until}. Order in time!",
      uz: "⏰ Aksiya {day} tugaydi: «{what}» — {discount}, {until} gacha. Ulgurib buyurtma bering!",
    },
    offerNewPrice: {
      ru: "теперь {price}",
      kk: "енді {price}",
      en: "now {price}",
      uz: "endi {price}",
    },
    offerToday: { ru: "сегодня", kk: "бүгін", en: "today", uz: "bugun" },
    offerTomorrow: { ru: "завтра", kk: "ертең", en: "tomorrow", uz: "ertaga" },
    similarHello: { ru: "Здравствуйте", kk: "Сәлеметсіз бе", en: "Hello", uz: "Assalomu alaykum" },
    offerOpen: { ru: "Посмотреть", kk: "Қарау", en: "View", uz: "Ko'rish" },
    ticketRate: {
      ru: "Обращение №{no} закрыто. Оцените, пожалуйста, как мы помогли, от 1 до 5.",
      kk: "№{no} өтініш жабылды. Қалай көмектескенімізді 1-ден 5-ке дейін бағалаңызшы.",
      en: "Request #{no} is closed. Please rate how we helped, from 1 to 5.",
      uz: "№{no} murojaat yopildi. Qanday yordam berganimizni 1 dan 5 gacha baholang.",
    },
    ticketOverdue: {
      ru: "Обращение №{no} ждёт ответа больше {hours} ч",
      kk: "№{no} өтініш {hours} сағаттан астам жауап күтуде",
      en: "Request #{no} has been waiting for a reply for over {hours} h",
      uz: "№{no} murojaat {hours} soatdan ortiq javob kutmoqda",
    },
    ticketLowRating: {
      ru: "Обращение №{no} оценили на {rating} из 5",
      kk: "№{no} өтінішке 5-тен {rating} баға қойылды",
      en: "Request #{no} was rated {rating} of 5",
      uz: "№{no} murojaatga 5 dan {rating} baho qo'yildi",
    },
    // Покупателю, когда клубное сообщение ушло VIP-ботом v3: сам VIP-бот в v4 не
    // продаёт, продлевают в основном боте магазина.
    clubViaMain: {
      ru: "Продлить можно в основном боте магазина: {link}",
      kk: "Дүкеннің негізгі ботында ұзартуға болады: {link}",
      en: "You can renew in the shop's main bot: {link}",
      uz: "Do'konning asosiy botida uzaytirish mumkin: {link}",
    },
    // Продавцу (170): по одноразовой ссылке ученика в чат клуба вошёл другой.
    clubJoinKicked: {
      ru: "В закрытый чат «{title}» по ссылке ученика {owner} вошёл другой человек ({who}). Его исключили. Ссылка ученика уже использована — пригласите ученика в чат сами.",
      kk: "«{title}» жабық чатына {owner} оқушының сілтемесімен басқа адам ({who}) кірді. Ол чаттан шығарылды. Оқушының сілтемесі пайдаланылып қойды — оқушыны чатқа өзіңіз шақырыңыз.",
      en: "Someone else ({who}) joined the private chat “{title}” using the link of student {owner}. They were removed. The student's link is already used, so please invite the student to the chat yourself.",
      uz: "«{title}» yopiq chatiga {owner} o'quvchining havolasi orqali boshqa odam ({who}) kirdi. U chatdan chiqarildi. O'quvchining havolasi ishlatib bo'lingan — o'quvchini chatga o'zingiz taklif qiling.",
    },
    clubJoinNotKicked: {
      ru: "В закрытый чат «{title}» по ссылке ученика {owner} вошёл другой человек ({who}), но исключить его не получилось. Проверьте, что бот — админ чата с правом банить, и исключите его сами.",
      kk: "«{title}» жабық чатына {owner} оқушының сілтемесімен басқа адам ({who}) кірді, бірақ оны шығару мүмкін болмады. Боттың чатта бан құқығы бар әкімші екенін тексеріп, оны өзіңіз шығарыңыз.",
      en: "Someone else ({who}) joined the private chat “{title}” using the link of student {owner}, but they couldn't be removed. Check that the bot is a chat admin allowed to ban members, and remove them yourself.",
      uz: "«{title}» yopiq chatiga {owner} o'quvchining havolasi orqali boshqa odam ({who}) kirdi, lekin uni chiqarib bo'lmadi. Bot chatda ban qilish huquqiga ega admin ekanini tekshiring va uni o'zingiz chiqaring.",
    },
    renewBtn: { ru: "Продлить", kk: "Ұзарту", en: "Renew", uz: "Uzaytirish" },
    renewOffBtn: {
      ru: "Не напоминать",
      kk: "Еске салмау",
      en: "Don't remind me",
      uz: "Eslatmang",
    },
    orderPhoto: {
      ru: "📦 Ваш заказ №{no} собран — вот как он выглядит.",
      kk: "📦 №{no} тапсырысыңыз жиналды — міне, оның көрінісі.",
      en: "📦 Your order №{no} is packed — here is how it looks.",
      uz: "📦 №{no} buyurtmangiz yig'ildi — mana uning ko'rinishi.",
    },
    payRemind: {
      ru: "Заказ №{no} ждёт оплаты: осталось {due}. Если есть вопрос или вы передумали, напишите нам здесь.",
      kk: "№{no} тапсырыс төлемді күтуде: қалғаны {due}. Сұрағыңыз болса немесе ойыңыз өзгерсе, бізге осында жазыңыз.",
      en: "Order №{no} is awaiting payment: {due} left. If you have a question or changed your mind, message us here.",
      uz: "№{no} buyurtma to'lovni kutmoqda: qolgani {due}. Savolingiz bo'lsa yoki fikringiz o'zgargan bo'lsa, bizga shu yerda yozing.",
    },
    giveawayWon: {
      ru: "🎉 Вы выиграли розыгрыш «{title}»! Приз: {prize}. Напишите нам здесь, и мы договоримся о получении.",
      kk: "🎉 Сіз «{title}» ұтыс ойынында жеңдіңіз! Жүлде: {prize}. Бізге осында жазыңыз, алу жолын келісеміз.",
      en: "🎉 You won the giveaway “{title}”! Prize: {prize}. Message us here and we'll arrange how you get it.",
      uz: "🎉 Siz «{title}» o'yinida g'olib bo'ldingiz! Sovg'a: {prize}. Bizga shu yerda yozing, olish tartibini kelishamiz.",
    },
    giveawayCode: {
      ru: "Ваш промокод: {code} — скидка {percent}% на один заказ до {until}.",
      kk: "Сіздің промокодыңыз: {code} — {until} дейін бір тапсырысқа {percent}% жеңілдік.",
      en: "Your promo code: {code} — {percent}% off one order until {until}.",
      uz: "Promokodingiz: {code} — {until} gacha bitta buyurtmaga {percent}% chegirma.",
    },
    referralReward: {
      ru: "🎁 Ваш друг получил свою покупку — спасибо, что пригласили! Ваш промокод: {code}, скидка {percent}% на один заказ.",
      kk: "🎁 Досыңыз сатып алғанын алды — шақырғаныңызға рахмет! Промокодыңыз: {code}, бір тапсырысқа {percent}% жеңілдік.",
      en: "🎁 Your friend has received their purchase — thanks for inviting them! Your promo code: {code}, {percent}% off one order.",
      uz: "🎁 Do'stingiz xaridini oldi — taklif qilganingiz uchun rahmat! Promokodingiz: {code}, bitta buyurtmaga {percent}% chegirma.",
    },
    giftSold: {
      ru: "🎁 Подарочный сертификат «{title}» оплачен. Код: {code}, номинал {face}. Код вводят при оформлении заказа в этом магазине — можно подарить.",
      kk: "🎁 «{title}» сыйлық сертификаты төленді. Код: {code}, номинал {face}. Кодты осы дүкенде тапсырыс рәсімдегенде енгізеді — сыйлауға болады.",
      en: "🎁 Gift certificate “{title}” is paid. Code: {code}, value {face}. The code is entered when ordering in this shop, so you can give it as a gift.",
      uz: "🎁 «{title}» sovg'a sertifikati to'landi. Kod: {code}, nominal {face}. Kod shu do'konda buyurtma berishda kiritiladi — sovg'a qilish mumkin.",
    },
    certificate: {
      ru: "🎓 Курс «{title}» пройден! Сертификат выдан на имя: {holder}.",
      kk: "🎓 «{title}» курсы аяқталды! Сертификат мына атқа берілді: {holder}.",
      en: "🎓 You've completed “{title}”! Certificate issued to: {holder}.",
      uz: "🎓 “{title}” kursi tugatildi! Sertifikat shu nomga berildi: {holder}.",
    },
  } satisfies Record<string, L>,
  LOCALE: { ru: "ru-RU", kk: "kk-KZ", en: "en-GB", uz: "uz-UZ" } satisfies L,
};

/** Кабинет ученика (cabinet/cabinet.ts). */
export const CABINET_TEXTS = {
  title: {
    ru: "Мои покупки",
    kk: "Менің сатып алғандарым",
    en: "My purchases",
    uz: "Mening xaridlarim",
  },
  invalid: {
    ru: "Ссылка устарела или неверна. Напишите продавцу — он пришлёт новую.",
    kk: "Сілтеме ескірген немесе қате. Сатушыға жазыңыз — ол жаңасын жібереді.",
    en: "This link has expired or is wrong. Message the seller and they'll send a new one.",
    uz: "Havola eskirgan yoki noto'g'ri. Sotuvchiga yozing — u yangisini yuboradi.",
  },
  until: {
    ru: "Доступ до",
    kk: "Қолжетімділік мерзімі",
    en: "Access until",
    uz: "Kirish muddati",
  },
  lessons: { ru: "Уроки", kk: "Сабақтар", en: "Lessons", uz: "Darslar" },
  opensOn: {
    ru: "Откроется",
    kk: "Ашылады",
    en: "Opens on",
    uz: "Ochiladi",
  },
  done: { ru: "Пройдено", kk: "Өтілді", en: "Done", uz: "O'tildi" },
  markDone: {
    ru: "Отметить пройденным",
    kk: "Өтілді деп белгілеу",
    en: "Mark as done",
    uz: "O'tildi deb belgilash",
  },
  openLink: {
    ru: "Открыть материал",
    kk: "Материалды ашу",
    en: "Open material",
    uz: "Materialni ochish",
  },
  noFiles: {
    ru: "Файлов нет — продавец пришлёт материалы в переписке.",
    kk: "Файлдар жоқ — сатушы материалдарды хат алмасуда жібереді.",
    en: "No files here — the seller will send the materials in the chat.",
    uz: "Fayllar yo'q — sotuvchi materiallarni yozishmada yuboradi.",
  },
} satisfies Record<string, Record<Lang, string>>;

/** Ответы на слова покупателя без модели (channels/words.ts, разбор 33.4). */
export const WORD_TEXTS = {
  /** Ссылка продавца (v3 admin_contact_link): {link} — как её задал продавец. */
  CONTACT_LINE: {
    ru: "Или напишите продавцу напрямую: {link}",
    kk: "Немесе сатушыға тікелей жазыңыз: {link}",
    en: "Or write to the seller directly: {link}",
    uz: "Yoki sotuvchiga to'g'ridan-to'g'ri yozing: {link}",
  },
  TICKET_NO: {
    ru: "Номер вашего обращения: №{no}",
    kk: "Өтінішіңіздің нөмірі: №{no}",
    en: "Your request number: #{no}",
    uz: "Murojaatingiz raqami: №{no}",
  },
  QUIZ_BTN: {
    ru: "🧩 Подобрать товар",
    kk: "🧩 Тауар таңдау",
    en: "🧩 Help me choose",
    uz: "🧩 Mahsulot tanlash",
  },
  QUIZ_STEP: {
    ru: "Вопрос {n} из {total}",
    kk: "{total} сұрақтың {n}-сі",
    en: "Question {n} of {total}",
    uz: "{total} savoldan {n}-si",
  },
  QUIZ_FOUND: {
    ru: "Вот что подходит под ваши ответы:",
    kk: "Жауаптарыңызға сәйкес келетіндер:",
    en: "Here's what matches your answers:",
    uz: "Javoblaringizga mos keladiganlar:",
  },
  QUIZ_NONE: {
    ru: "Под ваши ответы ничего не нашлось — посмотрите каталог или напишите нам.",
    kk: "Жауаптарыңызға ештеңе табылмады — каталогты қараңыз немесе бізге жазыңыз.",
    en: "Nothing matched your answers — have a look at the catalog or message us.",
    uz: "Javoblaringizga hech narsa topilmadi — katalogni ko'ring yoki bizga yozing.",
  },
  PROMO_HOW: {
    ru: "Промокод вводится в заказе: выберите товар, нажмите «Купить», потом «Промокод» на карточке заказа.",
    kk: "Промокод тапсырыста енгізіледі: тауарды таңдап, «Сатып алу», сосын тапсырыс карточкасындағы «Промокод» түймесін басыңыз.",
    en: "You enter a promo code in the order: pick an item, press “Buy”, then “Promo code” on the order card.",
    uz: "Promokod buyurtmada kiritiladi: mahsulotni tanlang, «Sotib olish»ni, keyin buyurtma kartasidagi «Promokod»ni bosing.",
  },
  GIFT_TO_SELLER: {
    ru: "🎁 Сертификат применяет продавец — передал ему, он ответит здесь.",
    kk: "🎁 Сертификатты сатушы қолданады — оған жібердім, ол осында жауап береді.",
    en: "🎁 The seller applies gift certificates — I've passed it on, they will reply here.",
    uz: "🎁 Sertifikatni sotuvchi qo'llaydi — unga uzatdim, u shu yerda javob beradi.",
  },
  // Самозапись дня рождения по ссылке ?start=bday (как v3 birthdayAsk).
  BDAY_ASK: {
    ru: "🎂 Когда у вас день рождения? Напишите дату, например 15.03 — поздравим с подарком.",
    kk: "🎂 Туған күніңіз қашан? Күнін жазыңыз, мысалы 15.03 — сыйлықпен құттықтаймыз.",
    en: "🎂 When is your birthday? Write the date, e.g. 15.03 — we'll greet you with a gift.",
    uz: "🎂 Tug'ilgan kuningiz qachon? Sanani yozing, masalan 15.03 — sovg'a bilan tabriklaymiz.",
  },
  BDAY_BAD: {
    ru: "Не разобрал дату. Напишите день и месяц, например 15.03.",
    kk: "Күнді түсінбедім. Күн мен айды жазыңыз, мысалы 15.03.",
    en: "I couldn't read the date. Write the day and month, e.g. 15.03.",
    uz: "Sanani tushunmadim. Kun va oyni yozing, masalan 15.03.",
  },
  BDAY_SAVED: {
    ru: "Запомнил 🎉 Поздравим в ваш день!",
    kk: "Есте сақтадым 🎉 Сіздің күніңізде құттықтаймыз!",
    en: "Saved 🎉 We'll greet you on your day!",
    uz: "Eslab qoldim 🎉 Sizning kuningizda tabriklaymiz!",
  },
  REF_WELCOME: {
    ru: "🎁 Вас пригласил друг. Ваш промокод {code} — скидка {percent}% на первый заказ: введите его на карточке заказа (кнопка «Промокод»).",
    kk: "🎁 Сізді досыңыз шақырды. Промокодыңыз {code} — алғашқы тапсырысқа {percent}% жеңілдік: оны тапсырыс карточкасында енгізіңіз («Промокод» түймесі).",
    en: "🎁 A friend invited you. Your promo code {code} gives {percent}% off your first order: enter it on the order card (the “Promo code” button).",
    uz: "🎁 Sizni do'stingiz taklif qildi. Promokodingiz {code} — birinchi buyurtmaga {percent}% chegirma: uni buyurtma kartasida kiriting («Promokod» tugmasi).",
  },
  REF_LINK: {
    ru: "Ваша ссылка для друзей: {link}\nДруг получит скидку {percent}% на первый заказ, а вы — промокод, когда он получит покупку.\nПо ссылке пришло: {came}, купили: {bought}.",
    kk: "Достарыңызға арналған сілтеме: {link}\nДосыңыз алғашқы тапсырысқа {percent}% жеңілдік алады, ал сіз ол тапсырысын алған соң промокод аласыз.\nСілтемемен келгені: {came}, сатып алғаны: {bought}.",
    en: "Your link for friends: {link}\nYour friend gets {percent}% off the first order, and you get a promo code once they receive their purchase.\nCame via your link: {came}, bought: {bought}.",
    uz: "Do'stlaringiz uchun havola: {link}\nDo'stingiz birinchi buyurtmaga {percent}% chegirma oladi, siz esa u xaridini olganda promokod olasiz.\nHavola orqali keldi: {came}, sotib oldi: {bought}.",
  },
} satisfies Record<string, L>;

/** Тест к уроку в чате (156, как v3 channels/telegram/course-quiz). */
export const LESSON_QUIZ_TEXTS = {
  BTN: {
    ru: "🧪 Пройти тест",
    kk: "🧪 Тестті тапсыру",
    en: "🧪 Take the quiz",
    uz: "🧪 Testni topshirish",
  } satisfies L,
  ASK: {
    ru: "🧪 Вопрос {n} из {total}",
    kk: "🧪 {total} сұрақтың {n}-і",
    en: "🧪 Question {n} of {total}",
    uz: "🧪 {total} ta savoldan {n}-si",
  } satisfies L,
  MULTI: {
    ru: "Можно выбрать несколько ответов, затем нажмите «Готово».",
    kk: "Бірнеше жауап таңдауға болады, содан кейін «Дайын» түймесін басыңыз.",
    en: "You can pick several answers, then tap “Done”.",
    uz: "Bir nechta javobni tanlash mumkin, so'ng «Tayyor» tugmasini bosing.",
  } satisfies L,
  READY: { ru: "✅ Готово", kk: "✅ Дайын", en: "✅ Done", uz: "✅ Tayyor" } satisfies L,
  PASSED: {
    ru: "🎉 Тест пройден: {score} из {total}. Урок засчитан.",
    kk: "🎉 Тест тапсырылды: {total}-нің {score}-і. Сабақ есептелді.",
    en: "🎉 Quiz passed: {score} of {total}. The lesson is counted.",
    uz: "🎉 Test topshirildi: {total} tadan {score} tasi. Dars hisoblandi.",
  } satisfies L,
  FAILED: {
    ru: "Результат: {score} из {total}. Нужно верных ответов: {pass}%.",
    kk: "Нәтиже: {total}-нің {score}-і. Дұрыс жауап керек: {pass}%.",
    en: "Result: {score} of {total}. Correct answers needed: {pass}%.",
    uz: "Natija: {total} tadan {score} tasi. To'g'ri javoblar kerak: {pass}%.",
  } satisfies L,
  LEFT: {
    ru: "Осталось попыток: {n}.",
    kk: "Қалған әрекет: {n}.",
    en: "Attempts left: {n}.",
    uz: "Qolgan urinishlar: {n}.",
  } satisfies L,
  ALREADY: {
    ru: "Этот тест вы уже прошли.",
    kk: "Бұл тестті сіз тапсырып қойдыңыз.",
    en: "You have already passed this quiz.",
    uz: "Bu testni allaqachon topshirgansiz.",
  } satisfies L,
  LIMIT: {
    ru: "Попытки теста закончились. Если нужна ещё одна — напишите продавцу.",
    kk: "Тест әрекеттері бітті. Тағы бір әрекет керек болса, сатушыға жазыңыз.",
    en: "No quiz attempts left. If you need another one, write to the seller.",
    uz: "Test urinishlari tugadi. Yana bittasi kerak bo'lsa, sotuvchiga yozing.",
  } satisfies L,
  WAIT: {
    ru: "Следующая попытка будет доступна через {min} мин.",
    kk: "Келесі әрекет {min} мин өткен соң қолжетімді болады.",
    en: "The next attempt will be available in {min} min.",
    uz: "Keyingi urinish {min} daqiqadan keyin mavjud bo'ladi.",
  } satisfies L,
  PAUSED: {
    ru: "Тест к этому уроку сейчас приостановлен. Напишите продавцу.",
    kk: "Бұл сабақтың тесті қазір тоқтатылған. Сатушыға жазыңыз.",
    en: "The quiz for this lesson is paused right now. Write to the seller.",
    uz: "Bu dars testi hozir to'xtatilgan. Sotuvchiga yozing.",
  } satisfies L,
  UNAVAILABLE: {
    ru: "Тест сейчас недоступен: урок закрыт или у него нет теста.",
    kk: "Тест қазір қолжетімсіз: сабақ жабық немесе тесті жоқ.",
    en: "The quiz is not available now: the lesson is closed or has no quiz.",
    uz: "Test hozir mavjud emas: dars yopiq yoki testi yo'q.",
  } satisfies L,
  CHANGED: {
    ru: "Продавец изменил тест, пока вы отвечали. Начните его заново.",
    kk: "Сіз жауап беріп жатқанда сатушы тестті өзгертті. Қайтадан бастаңыз.",
    en: "The seller changed the quiz while you were answering. Please start again.",
    uz: "Siz javob berayotganingizda sotuvchi testni o'zgartirdi. Qaytadan boshlang.",
  } satisfies L,
  NEEDED: {
    ru: "Этот урок засчитывается после теста.",
    kk: "Бұл сабақ тесттен кейін есептеледі.",
    en: "This lesson is counted once you pass the quiz.",
    uz: "Bu dars testdan keyin hisoblanadi.",
  } satisfies L,
  AGAIN: {
    ru: "Пройти ещё раз",
    kk: "Қайта тапсыру",
    en: "Try again",
    uz: "Qayta topshirish",
  } satisfies L,
  NEXT_LESSON: {
    ru: "Следующий урок",
    kk: "Келесі сабақ",
    en: "Next lesson",
    uz: "Keyingi dars",
  } satisfies L,
  TO_LESSON: {
    ru: "К уроку",
    kk: "Сабаққа",
    en: "Back to the lesson",
    uz: "Darsga",
  } satisfies L,
  IN_CHAT: {
    ru: "Тест к уроку — в чате бота: напишите «уроки» и откройте урок.",
    kk: "Сабақтың тесті — бот чатында: «сабақтар» деп жазып, сабақты ашыңыз.",
    en: "The lesson quiz is in the bot chat: write “lessons” and open the lesson.",
    uz: "Dars testi — bot chatida: «darslar» deb yozing va darsni oching.",
  } satisfies L,
};

/** Эфиры курса в чате (157). */
export const LIVE_CHAT_TEXTS = {
  BTN: { ru: "📅 Эфиры", kk: "📅 Эфирлер", en: "📅 Live sessions", uz: "📅 Efirlar" } satisfies L,
  TITLE: {
    ru: "Эфиры ваших курсов",
    kk: "Курстарыңыздың эфирлері",
    en: "Live sessions of your courses",
    uz: "Kurslaringiz efirlari",
  } satisfies L,
  NONE: {
    ru: "Эфиров по вашим курсам пока нет.",
    kk: "Курстарыңыз бойынша әзірге эфир жоқ.",
    en: "There are no live sessions for your courses yet.",
    uz: "Kurslaringiz bo'yicha hozircha efir yo'q.",
  } satisfies L,
  NOW: {
    ru: "идёт сейчас",
    kk: "қазір жүріп жатыр",
    en: "on now",
    uz: "hozir davom etmoqda",
  } satisfies L,
  PAST: { ru: "прошёл", kk: "өтті", en: "finished", uz: "o'tdi" } satisfies L,
  LINK_SOON: {
    ru: "Ссылка откроется за 15 минут до начала.",
    kk: "Сілтеме басталуға 15 минут қалғанда ашылады.",
    en: "The link opens 15 minutes before the start.",
    uz: "Havola boshlanishidan 15 daqiqa oldin ochiladi.",
  } satisfies L,
  NO_LINK: {
    ru: "Ссылку на эфир пришлёт школа.",
    kk: "Эфир сілтемесін мектеп жібереді.",
    en: "The school will send the link.",
    uz: "Efir havolasini maktab yuboradi.",
  } satisfies L,
  JOIN: {
    ru: "▶️ Войти в эфир",
    kk: "▶️ Эфирге кіру",
    en: "▶️ Join",
    uz: "▶️ Efirga kirish",
  } satisfies L,
  RECORDING: {
    ru: "🎬 Запись",
    kk: "🎬 Жазба",
    en: "🎬 Recording",
    uz: "🎬 Yozuv",
  } satisfies L,
};
