import type { Locale } from "@/core/i18n/locale";
import type { ModuleKey } from "@/core/modules/registry";

/**
 * Единственный источник списка ниш — по образцу lib/modules/registry.ts
 * («второго списка ключей не заводить нигде»). Ниша объявляется переменной
 * окружения деплоя (VERTICAL, см. vertical.server.ts), тем же способом, что
 * CONTROL_PLANE разделяет панель оператора и клиентский деплой из одного
 * бандла: один git, одно ядро, разные ветки поведения по настройке проекта
 * Vercel — не форк и не ветка в git.
 *
 * Ниша — не то же самое, что тип товара (products.fulfillment_kind). Ниша
 * задаёт умолчания и тексты деплоя; конкретный товар всё равно решает сам,
 * цифровой он или физический — кондитер может продать PDF-рецепт, а
 * образовательный проект — печатный воркбук.
 */

export type VerticalLocaleCopy = {
  /** Первая строка приветствия после выбора языка (welcomeStartHtml). */
  welcomeGreeting: string;
  /** Строка «→ …» с описанием каталога в том же приветствии. */
  welcomeCatalog: string;
  /** Строка «→ …» с описанием оплаты/получения там же. */
  welcomePayment: string;
  /** Кнопка главного меню и пункт «Информация» — было «💬 Связаться с автором». */
  contactBtn: string;
  /** Заглушка, пока не настроено видео-инструкция (app_settings). */
  instructionComingSoon: string;
  /** Умолчание для app_settings.instruction_caption, пока продавец не задал своё. */
  instructionDefaultCaption: string;
};

export type VerticalMode = "shop" | "consultant";

export type VerticalDef = {
  /** Как показывать в панели оператора. */
  title: string;
  /**
   * shop — витрина (каталог, заказы, оплата).
   * consultant — консультант в Direct: прайс и менеджер, без кассы и зон доставки.
   * Не путать с defaultFulfillment: у консультанта товары физические, но
   * чекаут кондитерской (зоны, самовывоз, задаток) не включается.
   */
  mode: VerticalMode;
  /** Умолчание для products.fulfillment_kind новых товаров этого деплоя. */
  defaultFulfillment: "digital" | "physical";
  /** Профильный текст бота (setMyDescription) — первые строки, до ссылок на оферту. */
  botDescriptionIntro: string;
  /** setMyShortDescription — лимит Telegram 120 символов. */
  shortDescription: string;
  /**
   * Модули сверх базового пакета, отмеченные в мастере подключения при выборе
   * этой ниши (панель оператора, Блок 10) — не гейт: продавец может снять
   * галочку. Только "available"-модули, "planned" в пресет не кладём.
   */
  suggestedModules: ModuleKey[];
  locales: Record<Locale, VerticalLocaleCopy>;
};

export const VERTICALS = {
  digital: {
    title: "Цифровые материалы",
    mode: "shop",
    defaultFulfillment: "digital",
    botDescriptionIntro:
      `📚 Каталог цифровых учебных материалов.\n` +
      `→ Выбор материалов и мгновенная выдача файлов после оплаты\n` +
      `→ Оплата картой / по реквизитам\n` +
      `→ Поддержка автора`,
    shortDescription:
      "Каталог материалов. Нажимая /start, вы принимаете оферту и политику конфиденциальности.",
    suggestedModules: ["multi_currency"],
    locales: {
      ru: {
        welcomeGreeting: "Добро пожаловать в магазин.",
        welcomeCatalog: "Каталог учебных материалов",
        welcomePayment: "Оплата и выдача файлов",
        contactBtn: "💬 Связаться с автором",
        instructionComingSoon:
          "📖 Инструкция скоро появится.\nПока: «Каталог» или «Поиск» → корзина → оплата → чек или Robokassa. Файлы придут после оплаты.",
        instructionDefaultCaption:
          "📖 Как пользоваться ботом: каталог → корзина → оплата → чек. Файлы придут после оплаты (картой или по чеку).",
      },
      kk: {
        welcomeGreeting: "Дүкенге қош келдіңіз!",
        welcomeCatalog: "Оқу материалдарының каталогы",
        welcomePayment: "Төлем және файлдарды алу",
        contactBtn: "💬 Автормен байланысу",
        instructionComingSoon:
          "📖 Нұсқаулық жақында қосылады.\nӘзірге: «Каталог» немесе «Іздеу» → себет → төлем → чек немесе Robokassa. Файлдар төлемнен кейін келеді.",
        instructionDefaultCaption:
          "📖 Ботты қалай пайдалану керек: каталог → себет → төлем → чек. Файлдар төлемнен кейін келеді (картамен немесе чекпен).",
      },
      en: {
        welcomeGreeting: "Welcome to the store!",
        welcomeCatalog: "Learning materials catalog",
        welcomePayment: "Payment and file delivery",
        contactBtn: "💬 Contact the author",
        instructionComingSoon:
          "📖 The guide is coming soon.\nFor now: “Catalog” or “Search” → cart → payment → receipt or Robokassa. Files arrive after payment.",
        instructionDefaultCaption:
          "📖 How to use the bot: catalog → cart → payment → receipt. Files arrive after payment (by card or receipt).",
      },
      uz: {
        welcomeGreeting: "Do‘konga xush kelibsiz!",
        welcomeCatalog: "O‘quv materiallari katalogi",
        welcomePayment: "To‘lov va fayllarni yetkazib berish",
        contactBtn: "💬 Muallif bilan bog‘lanish",
        instructionComingSoon:
          "📖 Yo‘riqnoma tez orada qo‘shiladi.\nHozircha: «Katalog» yoki «Qidirish» → savat → to‘lov → chek yoki Robokassa. Fayllar to‘lovdan so‘ng keladi.",
        instructionDefaultCaption:
          "📖 Botdan qanday foydalanish kerak: katalog → savat → to‘lov → chek. Fayllar to‘lovdan so‘ng keladi (karta yoki chek orqali).",
      },
    },
  },
  confectionery: {
    title: "Кондитерская",
    mode: "shop",
    defaultFulfillment: "physical",
    botDescriptionIntro:
      `🎂 Каталог тортов и десертов на заказ.\n` +
      `→ Выбор товара, дата получения и способ выдачи\n` +
      `→ Оплата картой / по реквизитам\n` +
      `→ Связь с кондитерской`,
    shortDescription:
      "Каталог тортов на заказ. Нажимая /start, вы принимаете оферту и политику конфиденциальности.",
    // stock — остаток на витринную позицию (не на заказ), multi_currency — как
    // у всех текущих клиентов.
    suggestedModules: ["multi_currency", "stock"],
    locales: {
      ru: {
        welcomeGreeting: "Добро пожаловать в кондитерскую.",
        welcomeCatalog: "Каталог тортов и десертов",
        welcomePayment: "Оплата и оформление заказа",
        contactBtn: "💬 Связаться с кондитерской",
        instructionComingSoon:
          "📖 Инструкция скоро появится.\nПока: «Каталог» или «Поиск» → корзина → дата получения → оплата. Заказ подтвердит кондитерская.",
        instructionDefaultCaption:
          "📖 Как пользоваться ботом: каталог → корзина → способ и дата получения → оплата. Кондитерская подтвердит заказ и сообщит, когда он будет готов.",
      },
      kk: {
        welcomeGreeting: "Кондитерлік дүкенге қош келдіңіз!",
        welcomeCatalog: "Торттар мен десерттер каталогы",
        welcomePayment: "Төлем және тапсырысты рәсімдеу",
        contactBtn: "💬 Кондитерлікпен байланысу",
        instructionComingSoon:
          "📖 Нұсқаулық жақында қосылады.\nӘзірге: «Каталог» немесе «Іздеу» → себет → алу күні → төлем. Тапсырысты кондитерлік растайды.",
        instructionDefaultCaption:
          "📖 Ботты қалай пайдалану керек: каталог → себет → алу тәсілі мен күні → төлем. Кондитерлік тапсырысты растап, дайын болған кезде хабарлайды.",
      },
      en: {
        welcomeGreeting: "Welcome to the bakery!",
        welcomeCatalog: "Cakes and desserts catalog",
        welcomePayment: "Payment and order placement",
        contactBtn: "💬 Contact the bakery",
        instructionComingSoon:
          "📖 The guide is coming soon.\nFor now: “Catalog” or “Search” → cart → pickup/delivery date → payment. The bakery will confirm your order.",
        instructionDefaultCaption:
          "📖 How to use the bot: catalog → cart → pickup/delivery method and date → payment. The bakery will confirm the order and let you know when it's ready.",
      },
      uz: {
        welcomeGreeting: "Qandolatxonaga xush kelibsiz!",
        welcomeCatalog: "Tortlar va desertlar katalogi",
        welcomePayment: "To‘lov va buyurtmani rasmiylashtirish",
        contactBtn: "💬 Qandolatxona bilan bog‘lanish",
        instructionComingSoon:
          "📖 Yo‘riqnoma tez orada qo‘shiladi.\nHozircha: «Katalog» yoki «Qidirish» → savat → olish sanasi → to‘lov. Buyurtmani qandolatxona tasdiqlaydi.",
        instructionDefaultCaption:
          "📖 Botdan qanday foydalanish kerak: katalog → savat → olish usuli va sanasi → to‘lov. Qandolatxona buyurtmani tasdiqlaydi va tayyor bo‘lganda xabar beradi.",
      },
    },
  },
  consultant: {
    title: "Консультант (ун. BOVI)",
    mode: "consultant",
    // Товары физические (дом. текстиль и т.п.), но UI кондитерской не включаем —
    // см. isPhysicalShopVertical: mode === "shop" && defaultFulfillment === "physical".
    defaultFulfillment: "physical",
    botDescriptionIntro:
      `Каталог в Instagram Direct.\n` +
      `→ Наличие и цена из прайса\n` +
      `→ Казахстан и Россия\n` +
      `→ Связь с менеджером`,
    shortDescription:
      "Консультант в Direct. Нажимая /start, вы принимаете оферту и политику конфиденциальности.",
    suggestedModules: ["instagram", "manager_chat"],
    locales: {
      ru: {
        welcomeGreeting: "Здравствуйте. Помогу подобрать товар из наличия.",
        welcomeCatalog: "Каталог по прайсу: размер, цвет, наличие",
        welcomePayment: "Оформление через менеджера",
        contactBtn: "💬 Связаться с менеджером",
        instructionComingSoon:
          "📖 Инструкция скоро появится.\nПока: напишите, что ищете — бот ответит по прайсу. «Купить» или «менеджер» — подключится живой менеджер.",
        instructionDefaultCaption:
          "📖 Напишите, что ищете, прямо в этот чат. Бот ответит по наличию и цене из прайса. Чтобы оформить заказ или поговорить с человеком — напишите «купить» или «менеджер».",
      },
      kk: {
        welcomeGreeting: "Сәлеметсіз бе. Қолда бар тауарды таңдауға көмектесемін.",
        welcomeCatalog: "Прайс бойынша каталог: өлшем, түс, қор",
        welcomePayment: "Менеджер арқылы рәсімдеу",
        contactBtn: "💬 Менеджермен байланысу",
        instructionComingSoon:
          "📖 Нұсқаулық жақында қосылады.\nӘзірге: не іздегеніңізді жазыңыз — бот прайс бойынша жауап береді. «Сатып алу» немесе «менеджер» — тірі менеджер қосылады.",
        instructionDefaultCaption:
          "📖 Не іздегеніңізді осы чатқа жазыңыз. Бот прайстағы қор мен баға бойынша жауап береді. Тапсырыс рәсімдеу немесе адаммен сөйлесу үшін «сатып алу» немесе «менеджер» деп жазыңыз.",
      },
      en: {
        welcomeGreeting: "Hello. I can help you pick an item from stock.",
        welcomeCatalog: "Catalog from the price list: size, color, stock",
        welcomePayment: "Checkout with a manager",
        contactBtn: "💬 Contact a manager",
        instructionComingSoon:
          "📖 The guide is coming soon.\nFor now: write what you need — the bot answers from the price list. “Buy” or “manager” connects a live manager.",
        instructionDefaultCaption:
          "📖 Write what you are looking for right in this chat. The bot answers with stock and price from the list. To place an order or talk to a person, write “buy” or “manager”.",
      },
      uz: {
        welcomeGreeting: "Salom. Mavjud tovardan tanlashga yordam beraman.",
        welcomeCatalog: "Narxlar ro‘yxati: o‘lcham, rang, qoldiq",
        welcomePayment: "Menejer orqali rasmiylashtirish",
        contactBtn: "💬 Menejer bilan bog‘lanish",
        instructionComingSoon:
          "📖 Yo‘riqnoma tez orada qo‘shiladi.\nHozircha: nima izlayotganingizni yozing — bot narxlar ro‘yxati bo‘yicha javob beradi. «Sotib olish» yoki «menejer» — jonli menejer ulanadi.",
        instructionDefaultCaption:
          "📖 Nima izlayotganingizni shu chatga yozing. Bot ro‘yxatdagi qoldiq va narx bo‘yicha javob beradi. Buyurtma yoki odam bilan gaplashish uchun «sotib olish» yoki «menejer» deb yozing.",
      },
    },
  },
  flowers: {
    title: "Цветы и букеты",
    mode: "shop",
    defaultFulfillment: "physical",
    botDescriptionIntro:
      `🌸 Доставка авторских букетов и свежих цветов.\n` +
      `→ Подбор букета по поводу и бюджету\n` +
      `→ Срочная доставка (от 60 мин) или к точной дате\n` +
      `→ Бесплатная открытка и фото букета перед отправкой`,
    shortDescription:
      "Доставка цветов и букетов. Нажимая /start, вы принимаете оферту и политику конфиденциальности.",
    suggestedModules: ["whatsapp", "stock", "multi_currency", "manager_chat", "smart_search"],
    locales: {
      ru: {
        welcomeGreeting: "Добро пожаловать в цветочную мастерскую!",
        welcomeCatalog: "Каталог букетов, роз и подарков",
        welcomePayment: "Оформление заказа и доставка",
        contactBtn: "💬 Связаться с флористом",
        instructionComingSoon:
          "📖 Инструкция скоро появится.\nПока: выберите букет из каталога или напишите бюджет — флорист поможет оформить заказ и пришлёт фото перед отправкой.",
        instructionDefaultCaption:
          "📖 Как заказать цветы: выберите букет → укажите дату и адрес доставки → добавьте текст открытки. Перед отправкой мы пришлём фото букета.",
      },
      kk: {
        welcomeGreeting: "Гүл шеберханасына қош келдіңіз!",
        welcomeCatalog: "Гүл шоқтары мен сыйлықтар каталогы",
        welcomePayment: "Тапсырыс беру және жеткізу",
        contactBtn: "💬 Флористпен байланысу",
        instructionComingSoon:
          "📖 Нұсқаулық жақында қосылады.\nӘзірге: каталогтан гүл шоғын таңдаңыз немесе бюджетіңізді жазыңыз — флорист тапсырыс беруге көмектеседі.",
        instructionDefaultCaption:
          "📖 Гүлге қалай тапсырыс беру керек: гүл шоғын таңдаңыз → жеткізу күні мен мекенжайын көрсетіңіз → құттықтау хатын қосыңыз.",
      },
      en: {
        welcomeGreeting: "Welcome to the flower boutique!",
        welcomeCatalog: "Bouquets, roses, and gift arrangements",
        welcomePayment: "Order placement and delivery",
        contactBtn: "💬 Contact a florist",
        instructionComingSoon:
          "📖 The guide is coming soon.\nFor now: pick a bouquet from the catalog or name your budget — our florist will assist you and send a photo before delivery.",
        instructionDefaultCaption:
          "📖 How to order flowers: select a bouquet → specify delivery date and address → add a postcard message. We'll send a photo before dispatch.",
      },
      uz: {
        welcomeGreeting: "Gul ustaxonasiga xush kelibsiz!",
        welcomeCatalog: "Guldastalar, atirgullar va sovg‘alar katalogi",
        welcomePayment: "Buyurtma berish va yetkazib berish",
        contactBtn: "💬 Florist bilan bog‘lanish",
        instructionComingSoon:
          "📖 Yo‘riqnoma tez orada qo‘shiladi.\nHozircha: katalogdan guldastani tanlang yoki byudjetingizni yozing — florist yordam beradi.",
        instructionDefaultCaption:
          "📖 Qanday buyurtma beriladi: guldastani tanlang → yetkazish sanasi va manzilini ko‘rsating → tabriknoma matnini qo‘shing.",
      },
    },
  },
  courses: {
    title: "Онлайн-школа",
    mode: "shop",
    defaultFulfillment: "digital",
    botDescriptionIntro:
      `🎓 Онлайн-обучение: курсы, уроки и домашние задания.\n` +
      `→ Уроки открываются по расписанию после оплаты\n` +
      `→ Домашние задания с проверкой преподавателя\n` +
      `→ Закрытый канал для учеников`,
    shortDescription:
      "Онлайн-курсы с проверкой домашних заданий. Нажимая /start, вы принимаете оферту и политику конфиденциальности.",
    // courses — уроки и домашние задания, vip — закрытый канал по подписке,
    // manager_chat — вопросы преподавателю в «Чате» админки.
    suggestedModules: ["courses", "vip", "manager_chat"],
    locales: {
      ru: {
        welcomeGreeting: "Добро пожаловать в онлайн-школу!",
        welcomeCatalog: "Курсы и программы обучения",
        welcomePayment: "Оплата и доступ к урокам",
        contactBtn: "💬 Написать преподавателю",
        instructionComingSoon:
          "📖 Инструкция скоро появится.\nПока: «Каталог» → выберите курс → оплата. После оплаты придёт ссылка на уроки, там же сдаются домашние задания.",
        instructionDefaultCaption:
          "📖 Как учиться: выберите курс → оплатите → откройте ссылку на уроки. Уроки открываются по расписанию, домашние задания сдаются на странице курса, преподаватель проверит и ответит.",
      },
      kk: {
        welcomeGreeting: "Онлайн-мектепке қош келдіңіз!",
        welcomeCatalog: "Курстар мен оқу бағдарламалары",
        welcomePayment: "Төлем және сабақтарға қолжетімділік",
        contactBtn: "💬 Оқытушыға жазу",
        instructionComingSoon:
          "📖 Нұсқаулық жақында қосылады.\nӘзірге: «Каталог» → курсты таңдаңыз → төлем. Төлемнен кейін сабақтарға сілтеме келеді, үй тапсырмасы да сонда тапсырылады.",
        instructionDefaultCaption:
          "📖 Қалай оқу керек: курсты таңдаңыз → төлеңіз → сабақтар сілтемесін ашыңыз. Сабақтар кесте бойынша ашылады, үй тапсырмасы курс бетінде тапсырылады, оқытушы тексеріп жауап береді.",
      },
      en: {
        welcomeGreeting: "Welcome to the online school!",
        welcomeCatalog: "Courses and learning programs",
        welcomePayment: "Payment and access to lessons",
        contactBtn: "💬 Message the teacher",
        instructionComingSoon:
          "📖 The guide is coming soon.\nFor now: “Catalog” → choose a course → pay. After payment you get a link to the lessons, where homework is submitted too.",
        instructionDefaultCaption:
          "📖 How to study: choose a course → pay → open the lessons link. Lessons open on schedule, homework is submitted on the course page, the teacher reviews it and replies.",
      },
      uz: {
        welcomeGreeting: "Onlayn maktabga xush kelibsiz!",
        welcomeCatalog: "Kurslar va o‘quv dasturlari",
        welcomePayment: "To‘lov va darslarga kirish",
        contactBtn: "💬 O‘qituvchiga yozish",
        instructionComingSoon:
          "📖 Yo‘riqnoma tez orada qo‘shiladi.\nHozircha: «Katalog» → kursni tanlang → to‘lov. To‘lovdan so‘ng darslar havolasi keladi, uy vazifasi ham o‘sha yerda topshiriladi.",
        instructionDefaultCaption:
          "📖 Qanday o‘qish kerak: kursni tanlang → to‘lang → darslar havolasini oching. Darslar jadval bo‘yicha ochiladi, uy vazifasi kurs sahifasida topshiriladi, o‘qituvchi tekshirib javob beradi.",
      },
    },
  },
  consultant_universal: {
    title: "Универсальный консультант",
    mode: "consultant",
    defaultFulfillment: "physical",
    botDescriptionIntro:
      `Интеллектуальный онлайн-консультант в Instagram Direct.\n` +
      `→ Консультации по товарам, услугам и регламентам компании\n` +
      `→ Быстрый ответ 24/7\n` +
      `→ Бесшовная связь с менеджером`,
    shortDescription:
      "Универсальный онлайн-консультант. Нажимая /start, вы принимаете оферту и политику конфиденциальности.",
    suggestedModules: ["instagram", "manager_chat", "smart_search", "multi_currency"],
    locales: {
      ru: {
        welcomeGreeting: "Здравствуйте! Чем могу вам помочь?",
        welcomeCatalog: "Консультация по ассортименту и услугам",
        welcomePayment: "Оформление заказа через менеджера",
        contactBtn: "💬 Связаться с менеджером",
        instructionComingSoon:
          "📖 Инструкция скоро появится.\nПока: напишите любой вопрос — консультант ответит по базе знаний компании.",
        instructionDefaultCaption:
          "📖 Задайте интересующий вопрос прямо в этом чате. Консультант предоставит информацию по услугам и товарам.",
      },
      kk: {
        welcomeGreeting: "Сәлеметсіз бе! Сізге қалай көмектесе аламын?",
        welcomeCatalog: "Тауарлар мен қызметтер бойынша кеңес",
        welcomePayment: "Тапсырысты менеджер арқылы рәсімдеу",
        contactBtn: "💬 Менеджермен байланысу",
        instructionComingSoon:
          "📖 Нұсқаулық жақында қосылады.\nӘзірге: кез келген сұрағыңызды жазыңыз — кеңесші компанияның білім базасы бойынша жауап береді.",
        instructionDefaultCaption:
          "📖 Сұрағыңызды осы чатқа жазыңыз. Кеңесші қызметтер мен тауарлар туралы толық ақпарат береді.",
      },
      en: {
        welcomeGreeting: "Hello! How can I assist you today?",
        welcomeCatalog: "Assistance with products and services",
        welcomePayment: "Order processing with a manager",
        contactBtn: "💬 Contact a manager",
        instructionComingSoon:
          "📖 Guide coming soon.\nFor now: send any question — the assistant will answer based on company knowledge.",
        instructionDefaultCaption:
          "📖 Ask any question right in this chat. The consultant will provide accurate details on products and services.",
      },
      uz: {
        welcomeGreeting: "Salom! Sizga qanday yordam bera olaman?",
        welcomeCatalog: "Mahsulotlar va xizmatlar bo'yicha maslahat",
        welcomePayment: "Buyurtmani menejer orqali rasmiylashtirish",
        contactBtn: "💬 Menejer bilan bog'lanish",
        instructionComingSoon:
          "📖 Yo'riqnoma tez orada qo'shiladi.\nHozircha: istalgan savolingizni yozing — maslahatchi kompaniya ma'lumotlari asosida javob beradi.",
        instructionDefaultCaption:
          "📖 Savolingizni shu chatga yozing. Maslahatchi tovarlar va xizmatlar haqida ma'lumot beradi.",
      },
    },
  },
  print3d: {
    // Заказы ведёт студия в Google Таблице. Бот связывает заказ с клиентом
    // по контакту или номеру с чека, в зависимости от настроек студии.
    title: "Студия 3D-печати",
    mode: "shop",
    defaultFulfillment: "physical",
    botDescriptionIntro:
      `🖨 Студия 3D-печати.\n` +
      `→ Нажмите «Старт», чтобы получать информацию о заказах\n` +
      `→ Вопросы мастеру прямо в этом чате`,
    shortDescription:
      "Студия 3D-печати: информация о заказах. Нажимая /start, вы принимаете оферту и политику конфиденциальности.",
    suggestedModules: [],
    locales: {
      ru: {
        welcomeGreeting: "Здравствуйте! Это бот студии 3D-печати.",
        welcomeCatalog: "Заказ по номеру с чека",
        welcomePayment: "Сообщим, когда заказ будет готов",
        contactBtn: "💬 Написать мастеру",
        instructionComingSoon: "📖 Пришлите номер заказа с чека — бот покажет ваш заказ.",
        instructionDefaultCaption:
          "📖 Пришлите номер заказа с чека. Когда заказ будет готов, бот напишет.",
      },
      kk: {
        welcomeGreeting: "Сәлеметсіз бе! Бұл 3D-басып шығару студиясының боты.",
        welcomeCatalog: "Чектегі нөмір бойынша тапсырыс",
        welcomePayment: "Тапсырыс дайын болғанда хабарлаймыз",
        contactBtn: "💬 Шеберге жазу",
        instructionComingSoon:
          "📖 Чектегі тапсырыс нөмірін жіберіңіз — бот тапсырысыңызды көрсетеді.",
        instructionDefaultCaption:
          "📖 Чектегі тапсырыс нөмірін жіберіңіз. Тапсырыс дайын болғанда бот жазады.",
      },
      en: {
        welcomeGreeting: "Hello! This is the 3D printing studio bot.",
        welcomeCatalog: "Your order by the receipt number",
        welcomePayment: "We'll let you know when it's ready",
        contactBtn: "💬 Message the studio",
        instructionComingSoon:
          "📖 Send the order number from your receipt and the bot will show your order.",
        instructionDefaultCaption:
          "📖 Send the order number from your receipt. The bot will message you when it's ready.",
      },
      uz: {
        welcomeGreeting: "Assalomu alaykum! Bu 3D bosma studiyasining boti.",
        welcomeCatalog: "Chekdagi raqam bo‘yicha buyurtma",
        welcomePayment: "Buyurtma tayyor bo‘lganda xabar beramiz",
        contactBtn: "💬 Ustaga yozish",
        instructionComingSoon:
          "📖 Chekdagi buyurtma raqamini yuboring — bot buyurtmangizni ko‘rsatadi.",
        instructionDefaultCaption:
          "📖 Chekdagi buyurtma raqamini yuboring. Buyurtma tayyor bo‘lganda bot yozadi.",
      },
    },
  },
} as const satisfies Record<string, VerticalDef>;

export type VerticalKey = keyof typeof VERTICALS;

export const VERTICAL_KEYS = Object.keys(VERTICALS) as VerticalKey[];

export function verticalDef(key: VerticalKey): VerticalDef {
  return VERTICALS[key];
}

/** Кондитерская и цветочная витрина: зоны, самовывоз, физическая доставка. */
export function isPhysicalShopVertical(key: VerticalKey): boolean {
  const def = VERTICALS[key];
  return def.mode === "shop" && def.defaultFulfillment === "physical";
}

export function isConsultantVertical(key: VerticalKey): boolean {
  return VERTICALS[key].mode === "consultant";
}

/**
 * Работает ли ИИ-консультант. Это отдельный продукт, а не функция магазина
 * (решение Якова 23.12.2026): у ниш консультанта он включён, пока его не
 * выключили тумблером `consultant_enabled`; у магазина его нет, даже если
 * тумблер остался включён с прежних времён.
 */
export function consultantOn(key: VerticalKey, flag: string | null | undefined): boolean {
  return isConsultantVertical(key) && flag?.trim() !== "false";
}

export function isFlowersVertical(key: VerticalKey): boolean {
  return key === "flowers";
}

/** Онлайн-школа: курсы с уроками и домашними заданиями (docs/COURSES-NICHE.md). */
export function isCoursesVertical(key: VerticalKey): boolean {
  return key === "courses";
}
