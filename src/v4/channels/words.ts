import type { CardLang } from "./card";

/**
 * Слова покупателя, на которые магазин v4 отвечает и без модели. Экзамен 02.12:
 * золотые диалоги v3 «позови человека», «каталог», «оплатила», поиск по названию —
 * в v4 свободный текст ждал модель, а её нет: покупатель получал тишину.
 * Списки слов — из v3 (channels/zernio/human-call.ts, Б9), без его зависимостей.
 */

const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const WHO_RU = "(?:человека|человек|оператора|оператор|менеджера|менеджер|продавца|продавец)";
const HUMAN: RegExp[] = [
  new RegExp(
    `^(?:(?:позови|позовите|позвать|вызови|вызовите|хочу|нужен|нужна|можно|дайте|соедините|соедини)\\s+)*(?:(?:живого|живой|настоящего|реального)\\s+)?${WHO_RU}(?:\\s+пожалуйста)?$`,
  ),
  new RegExp(
    `^(?:хочу\\s+|можно\\s+)?(?:поговорить|связаться|соедините|соедини)\\s+(?:с|к)\\s+(?:живым\\s+)?(?:человеком|оператором|менеджером|продавцом)(?:\\s+пожалуйста)?$`,
  ),
  /^(?:тірі\s+)?(?:адам|сатушы|менеджер|оператор)(?:ды|ны|ді|ні)?(?:\s+(?:шақыр|шақырыңыз|шақыру|керек))?$/,
  /^(?:(?:call|get|i want|i need|need|talk to|speak to|speak with|connect me to|connect me with)\s+)*(?:(?:a|the|real|live)\s+)*(?:human|person|operator|manager|seller|agent)(?:\s+please)?$/,
  /^(?:jonli\s+)?(?:odam|inson|sotuvchi|menejer|operator)(?:ni|ga)?(?:\s+(?:chaqiring|chaqir|kerak))?$/,
];

const LANG_WORDS: Array<[CardLang, RegExp]> = [
  ["ru", /^(?:ru|rus|русский|русском|по русски|на русском|орысша|rus tili|russian)$/],
  [
    "kk",
    /^(?:kk|kz|қазақша|казакша|қазақ тілі|қазақ тілінде|казахский|на казахском|kazakh|qazaqsha)$/,
  ],
  [
    "uz",
    /^(?:uz|o z?bek(?:cha| tili)?|oz?bekcha|uzbek|узбекский|на узбекском|ўзбекча|ўзбек тили|ozbekcha)$/,
  ],
  ["en", /^(?:en|eng|english|in english|английский|на английском|ағылшынша|inglizcha)$/],
];

/**
 * Язык словами на шаге языка: в Instagram и WhatsApp кнопок не больше трёх,
 * и четвёртый язык выбирается словом («english», «o‘zbekcha»).
 */
export function languageWord(text: string): CardLang | null {
  const t = norm(text.replace(/[ʻ'‘`’]/g, ""));
  for (const [lang, re] of LANG_WORDS) if (re.test(t) || re.test(norm(text))) return lang;
  return null;
}

const REORDER: RegExp[] = [
  /^(?:(?:хочу|можно|давайте|сделайте|оформите)\s+)?(?:как|так же как|то же что)\s+(?:и\s+)?в\s+(?:прошлый|прошлом|предыдущий|тот)\s+раз(?:е)?(?:\s+пожалуйста)?$/,
  /^(?:повтори(?:те)?|повторить)\s+(?:мой\s+|прошлый\s+|последний\s+)?заказ(?:\s+пожалуйста)?$/,
  /^(?:то же самое|тоже самое)(?:\s+что\s+в\s+прошлый\s+раз)?$/,
  /^(?:өткен(?:дегі)?|бұрынғы|алдыңғы)\s+(?:жолғыдай|жолдағыдай|ретті|тапсырысты)(?:\s+(?:қайтала|қайталаңыз))?$/,
  /^(?:өткендегідей|бұрынғыдай|алдыңғыдай)$/,
  /^(?:o\s?tgan|oldingi)\s+(?:safargidek|safardagidek|buyurtmani(?:\s+takrorlang)?)$/,
  /^(?:avvalgidek|oldingidek|otgan safargidek)$/,
  /^(?:same as (?:last time|before)|repeat (?:my |the )?(?:last )?order|(?:the )?same again)(?:\s+please)?$/,
];

/** Метки «#кпп» в реплике покупателя, без решётки, в нижнем регистре. */
export function hashTags(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/#([\p{L}\p{N}_-]{2,40})/gu)) out.add(m[1]!.toLowerCase());
  return [...out];
}

/** «Как в прошлый раз» — повторить последний оплаченный заказ. */
export function isReorderWord(text: string): boolean {
  const t = norm(text.replace(/[ʻ'‘`’]/g, ""));
  return t.length > 0 && t.length <= 60 && REORDER.some((re) => re.test(t));
}

/** «Мои заказы» (150): заголовок списка, пустой список и состояние заказа. */
export const MY_ORDERS: Record<"head" | "none", Record<CardLang, string>> = {
  head: {
    ru: "Ваши последние заказы:",
    kk: "Соңғы тапсырыстарыңыз:",
    en: "Your latest orders:",
    uz: "Oxirgi buyurtmalaringiz:",
  },
  none: {
    ru: "Заказов у вас пока нет. Вот каталог:",
    kk: "Сізде әзірге тапсырыс жоқ. Міне, каталог:",
    en: "You have no orders yet. Here is the catalog:",
    uz: "Sizda hali buyurtma yo'q. Mana katalog:",
  },
};
export const ORDER_STATE_WORD: Record<
  "unpaid" | "partial" | "review" | "paid" | "fulfilled" | "cancelled" | "expired",
  Record<CardLang, string>
> = {
  unpaid: {
    ru: "ждёт оплаты",
    kk: "төлемді күтуде",
    en: "awaiting payment",
    uz: "to'lov kutilmoqda",
  },
  partial: {
    ru: "оплачен частично",
    kk: "ішінара төленді",
    en: "partly paid",
    uz: "qisman to'langan",
  },
  review: {
    ru: "чек на проверке",
    kk: "чек тексерілуде",
    en: "receipt under review",
    uz: "chek tekshirilmoqda",
  },
  paid: { ru: "оплачен", kk: "төленді", en: "paid", uz: "to'langan" },
  fulfilled: { ru: "выдан", kk: "берілді", en: "delivered", uz: "topshirildi" },
  cancelled: { ru: "отменён", kk: "болдырылмады", en: "cancelled", uz: "bekor qilingan" },
  expired: { ru: "истёк", kk: "мерзімі өтті", en: "expired", uz: "muddati o'tgan" },
};

/** Оплаченных заказов нет: честно и каталог следом. */
export const NO_REORDER: Record<CardLang, string> = {
  ru: "Оплаченных заказов у вас пока нет, повторять нечего. Вот каталог:",
  kk: "Сізде әзірге төленген тапсырыс жоқ, қайталайтын ештеңе жоқ. Міне, каталог:",
  en: "You have no paid orders yet, so there is nothing to repeat. Here is the catalog:",
  uz: "Sizda hali to'langan buyurtma yo'q, takrorlash uchun hech narsa yo'q. Mana katalog:",
};

/** Весь текст — просьба позвать человека. Слово внутри длинного вопроса не считается. */
export function isHumanCallWord(text: string): boolean {
  const t = norm(text);
  return t.length > 0 && t.length <= 60 && HUMAN.some((re) => re.test(t));
}

const CATALOG = new Set([
  "каталог",
  "каталог товаров",
  "меню",
  "товары",
  "katalog",
  "catalog",
  "catalogue",
  "menu",
  "tovarlar",
  "тауарлар",
]);

/** «каталог», «меню» — открыть каталог, а не искать товар с этим словом. */
export function isCatalogWord(text: string): boolean {
  return CATALOG.has(norm(text));
}

const PAID =
  /(?:^|\s)(?:оплатил[аи]?|оплачено|перевел[аи]?|перевёл|скинул[аи]?|отправил[аи]? деньги|төледім|төлед[іi]к|аудардым|to[ʻ'‘`]?ladim|o[ʻ'‘`]?tkazdim|i paid|paid|sent the money)(?:\s|$)/;

/** «Оплатила на каспи» — рассказ об оплате: попросить чек, а не молчать. */
export function isPaidReport(text: string): boolean {
  const t = norm(text);
  return t.length > 0 && t.length <= 120 && PAID.test(t);
}

const PROMO_WORD =
  /(?:^|\s)(?:промокод\w*|промо код\w*|купон\w*|promo ?code\w*|promokod\w*|coupon\w*)(?:\s|$)/;

/** «Есть промокод», «куда ввести промокод» (разбор 33.4): сам код ловит typedPromo. */
export function isPromoWord(text: string): boolean {
  const t = norm(text);
  return t.length > 0 && t.length <= 80 && PROMO_WORD.test(t);
}

const GIFT_WORD =
  /(?:^|\s)(?:сертификат\w*|подарочн\w* карт\w*|gift ?card\w*|gift certificate\w*|certificate\w*|sertifikat\w*)(?:\s|$)/;

/** «У меня сертификат» (33.4): сертификат применяет продавец — зовём его, а не ищем товар. */
export function isGiftWord(text: string): boolean {
  const t = norm(text);
  return t.length > 0 && t.length <= 80 && GIFT_WORD.test(t);
}

const INVITE_WORD =
  /(?:^|\s)(?:реферал\w*|пригласить друга|пригласи друга|пригласить друзей|позвать друга|ссылка для друзей|досымды шақыру|достарды шақыру|invite (?:a )?friends?|referral\w*|do ?st\w* taklif\w*|taklif havola\w*)(?:\s|$)/;

/** «Пригласить друга», «реферальная ссылка» (33.4): своя ссылка ref_<id> и сводка. */
export function isInviteWord(text: string): boolean {
  const t = norm(text);
  return t.length > 0 && t.length <= 80 && INVITE_WORD.test(t);
}

/** Слова для поиска товара: короткая реплика без шага оформления. */
export function searchWords(text: string): string[] | null {
  const t = norm(text);
  const words = t.split(" ").filter((w) => w.length >= 3);
  if (words.length === 0 || t.split(" ").length > 3) return null;
  return words;
}

/** Есть ли в названии товара каждое слово (без учёта регистра и знаков). */
export function titleMatches(title: string, words: readonly string[]): boolean {
  const t = norm(title);
  return words.every((w) => t.includes(w));
}

/**
 * «1, 3», «1 и 2», «2+4»: только номера товаров из каталога, хотя бы два разных,
 * каждый от 1 до max. Один номер не берём: «5» бывает ответом на другой вопрос.
 */
export function pickNumbers(text: string, max: number): number[] | null {
  const t = norm(text.replace(/\+/g, " "));
  if (!t || !/^\d+(?:\s+(?:(?:и|and|және|va)\s+)?\d+)+$/.test(t)) return null;
  const nums = [
    ...new Set(
      t
        .split(" ")
        .filter((w) => /^\d+$/.test(w))
        .map(Number),
    ),
  ];
  if (nums.length < 2 || nums.some((n) => n < 1 || n > max)) return null;
  return nums;
}

/** После списка в Direct покупатель написал словами, а не номером — одна подсказка (как v3). */
export const LIST_HINT: Record<CardLang, string> = {
  ru: "Напишите номер из списка — например, 1. Или задайте вопрос, продавец ответит.",
  kk: "Тізімнен нөмірді жазыңыз — мысалы, 1. Немесе сұрақ қойыңыз, сатушы жауап береді.",
  en: "Type a number from the list, for example 1. Or ask a question and the seller will reply.",
  uz: "Ro'yxatdan raqamni yozing, masalan 1. Yoki savol bering, sotuvchi javob beradi.",
};

export const HUMAN_REPLY: Record<CardLang, string> = {
  ru: "🙋 Позвал продавца — он ответит вам здесь.",
  kk: "🙋 Сатушыны шақырдым — ол сізге осы жерде жауап береді.",
  en: "🙋 I've called the seller — they will reply to you here.",
  uz: "🙋 Sotuvchini chaqirdim — u shu yerda javob beradi.",
};

export const PHOTO_TO_SELLER: Record<CardLang, string> = {
  ru: "Передал ваше фото продавцу. Если нужен каталог — напишите «каталог».",
  kk: "Фотоңызды сатушыға жібердім. Каталог керек болса — «каталог» деп жазыңыз.",
  en: "I passed your photo to the seller. For the catalog, write “catalog”.",
  uz: "Rasmingizni sotuvchiga uzatdim. Katalog kerak bo'lsa — «katalog» deb yozing.",
};

/** «Купить» по уже купленному: заказ выдан или чек на проверке (053, owned_order). */
export const OWNED: Record<"fulfilled" | "paid" | "review", Record<CardLang, string>> = {
  paid: {
    ru: "Заказ №{no} уже оплачен — материал придёт сюда, второй раз платить не нужно.",
    kk: "№{no} тапсырыс төленген — материал осында келеді, қайта төлеудің қажеті жоқ.",
    en: "Order №{no} is already paid — the material will arrive here, no need to pay again.",
    uz: "№{no} buyurtma to'langan — material shu yerga keladi, qayta to'lash shart emas.",
  },
  fulfilled: {
    ru: "Этот материал у вас уже есть: заказ №{no} выдан — ссылка в сообщениях выше.",
    kk: "Бұл материал сізде бар: №{no} тапсырыс берілді — сілтеме жоғарыдағы хабарламаларда.",
    en: "You already have this: order №{no} has been delivered — the link is in the messages above.",
    uz: "Bu material sizda bor: №{no} buyurtma berilgan — havola yuqoridagi xabarlarda.",
  },
  review: {
    ru: "Чек по заказу №{no} уже у продавца на проверке — материал придёт сюда после подтверждения.",
    kk: "№{no} тапсырыстың чегі сатушыда тексерілуде — растағаннан кейін материал осында келеді.",
    en: "The receipt for order №{no} is already with the seller for checking — the material will arrive here once confirmed.",
    uz: "№{no} buyurtma cheki sotuvchida tekshirilmoqda — tasdiqlangandan keyin material shu yerga keladi.",
  },
};

/**
 * Почему вместо карточки товара открылся каталог (разбор 10.1, 10.3): раньше
 * покупатель видел «вернулись в каталог» без объяснения.
 */
export const OFFER_GONE: Record<
  | "unavailable"
  | "mixed"
  | "too_many"
  | "gone"
  | "sold_out"
  | "renew_off"
  | "unsub"
  | "resub"
  | "rated"
  | "rate_denied",
  Record<CardLang, string>
> = {
  rated: {
    ru: "Спасибо за оценку!",
    kk: "Бағаңызға рақмет!",
    en: "Thank you for your rating!",
    uz: "Bahoyingiz uchun rahmat!",
  },
  rate_denied: {
    ru: "Оценить можно товар, который вы уже получили.",
    kk: "Тек алған тауарыңызды бағалай аласыз.",
    en: "You can rate a product once you have received it.",
    uz: "Faqat olgan mahsulotingizni baholay olasiz.",
  },
  unsub: {
    ru: "Готово: акции и новости больше не пришлём. Сообщения о заказах будут приходить. Передумаете — напишите «подписаться».",
    kk: "Дайын: акциялар мен жаңалықтарды енді жібермейміз. Тапсырыс туралы хабарлар келе береді. Ойыңыз өзгерсе, «жазылу» деп жазыңыз.",
    en: "Done: no more sales or news from us. Order messages will still arrive. Changed your mind? Write “subscribe”.",
    uz: "Tayyor: aksiya va yangiliklarni endi yubormaymiz. Buyurtma haqidagi xabarlar kelaveradi. Fikringiz o'zgarsa, «obuna» deb yozing.",
  },
  resub: {
    ru: "Вы снова подписаны на акции и новости.",
    kk: "Сіз акциялар мен жаңалықтарға қайта жазылдыңыз.",
    en: "You are subscribed to sales and news again.",
    uz: "Siz aksiya va yangiliklarga qayta obuna bo'ldingiz.",
  },
  renew_off: {
    ru: "Хорошо, больше не напомним об этом товаре.",
    kk: "Жақсы, бұл тауар туралы енді еске салмаймыз.",
    en: "OK, we won't remind you about this product again.",
    uz: "Yaxshi, bu mahsulot haqida boshqa eslatmaymiz.",
  },
  unavailable: {
    ru: "Этого товара сейчас нет — выберите другой.",
    kk: "Бұл тауар қазір жоқ — басқасын таңдаңыз.",
    en: "This item is not available right now — please choose another one.",
    uz: "Bu mahsulot hozir yo'q — boshqasini tanlang.",
  },
  mixed: {
    ru: "Товары с доставкой и цифровые оформляются отдельными заказами — выберите что-то одно.",
    kk: "Жеткізілетін және цифрлық тауарлар бөлек тапсырыспен рәсімделеді — біреуін таңдаңыз.",
    en: "Delivered and digital items are ordered separately — please choose one kind.",
    uz: "Yetkaziladigan va raqamli mahsulotlar alohida buyurtma qilinadi — bittasini tanlang.",
  },
  too_many: {
    ru: "Слишком много товаров в одном заказе — выберите поменьше.",
    kk: "Бір тапсырыста тауар тым көп — азырақ таңдаңыз.",
    en: "Too many items in one order — please choose fewer.",
    uz: "Bitta buyurtmada mahsulot juda ko'p — kamroq tanlang.",
  },
  sold_out: {
    ru: "Этот товар закончился — выберите другой.",
    kk: "Бұл тауар таусылды — басқасын таңдаңыз.",
    en: "This item is sold out — please choose another one.",
    uz: "Bu mahsulot tugadi — boshqasini tanlang.",
  },
  gone: {
    ru: "Это предложение больше не действует — выберите товар заново.",
    kk: "Бұл ұсыныс енді жарамсыз — тауарды қайта таңдаңыз.",
    en: "This offer is no longer valid — please choose the item again.",
    uz: "Bu taklif endi amal qilmaydi — mahsulotni qaytadan tanlang.",
  },
};

/** «Купить» по устаревшему предложению: новая карточка и строка, почему цена другая (10.3). */
export const OFFER_RENEWED: Record<"expired" | "price_changed", Record<CardLang, string>> = {
  expired: {
    ru: "Прежнее предложение истекло — вот актуальное. Нажмите «Купить» ещё раз.",
    kk: "Бұрынғы ұсыныстың мерзімі өтті — міне, жаңасы. «Сатып алу» батырмасын қайта басыңыз.",
    en: "The previous offer has expired — here is the current one. Tap “Buy” again.",
    uz: "Avvalgi taklif muddati tugadi — mana amaldagisi. “Sotib olish”ni yana bosing.",
  },
  price_changed: {
    ru: "Цена изменилась — вот актуальная. Нажмите «Купить» ещё раз.",
    kk: "Баға өзгерді — міне, жаңасы. «Сатып алу» батырмасын қайта басыңыз.",
    en: "The price has changed — here is the current one. Tap “Buy” again.",
    uz: "Narx o'zgardi — mana amaldagisi. “Sotib olish”ni yana bosing.",
  },
};

/** Отказ предложения → строка покупателю. */
export function offerGoneKey(reason: string): keyof typeof OFFER_GONE {
  if (reason === "product_unavailable") return "unavailable";
  if (reason === "mixed_cart") return "mixed";
  if (reason === "too_many") return "too_many";
  if (reason === "sold_out") return "sold_out";
  return "gone";
}

/**
 * Согласие на карточку после комментария (вторая ступень Direct): «+», «да»,
 * «хочу», «давай» и такие же короткие ответы на четырёх языках. Карточку забирает
 * только согласие: вопрос, жалоба или другая реплика уходит в обычный ход магазина.
 */
const PLUS_WORDS =
  /^(?:да|ага|хочу|давай|давайте|можно|конечно|ок|окей|иә|ия|әрине|қалаймын|болады|yes|yeah|yep|ok|okay|sure|please|ha|xa|mayli|albatta|xohlayman)(?:\s+(?:пожалуйста|please|рахмет|спасибо))?$/;
export function isPlusReply(text: string): boolean {
  const raw = text.trim();
  if (/^\+{1,5}$/.test(raw)) return true;
  if (/^\+\s*\S{0,12}$/u.test(raw) && raw.length <= 14) return true;
  return PLUS_WORDS.test(norm(raw));
}

/** Тот же файл чека прислали ещё раз (разбор 06.12, 14.4): не молчим, продавец посмотрит. */
export const RECEIPT_REPEAT: Record<CardLang, string> = {
  ru: "Этот чек уже получен. Если он за этот заказ — ждём проверки. Если за другой — продавец посмотрит и ответит.",
  kk: "Бұл чек бұрын келген. Осы тапсырыс үшін болса — тексеруді күтеміз. Басқа тапсырыс үшін болса — сатушы қарап, жауап береді.",
  en: "We already have this receipt. If it's for this order, it's being checked. If it's for another order, the seller will look and reply.",
  uz: "Bu chek avval kelgan. Shu buyurtma uchun bo'lsa — tekshiruvni kutamiz. Boshqa buyurtma uchun bo'lsa — sotuvchi ko'rib, javob beradi.",
};
