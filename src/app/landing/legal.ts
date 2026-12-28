/**
 * Правовые страницы самой платформы: /legal/privacy и /legal/terms на четырёх
 * языках. Это документы FrogFlow перед продавцами (владельцами магазинов), а не
 * оферты магазинов: у каждого магазина свои тексты на /s/<магазин>/legal/*.
 * Тексты описывают то, что платформа делает сейчас; реквизиты и окончательную
 * редакцию проверяет юрист. Имена, title и description — в ./legal-links
 * (лёгкий модуль для подвала и head), здесь только тело документа.
 */
import type { Locale } from "@/core/i18n/locale";
import type { LegalDoc } from "./legal-links";

export type LegalSection = { h: string; p: string[] };
export type LegalText = { h1: string; lead: string; sections: LegalSection[] };

/** Дата редакции (ISO). */
export const LEGAL_UPDATED = "2026-12-28";

export const LEGAL_UI: Record<Locale, { updated: string; contact: string; back: string }> = {
  ru: { updated: "Редакция от", contact: "Вопросы по документу", back: "На главную" },
  kk: { updated: "Редакция күні", contact: "Құжат бойынша сұрақтар", back: "Басты бетке" },
  en: { updated: "Version of", contact: "Questions about this document", back: "Home" },
  uz: { updated: "Tahrir sanasi", contact: "Hujjat bo‘yicha savollar", back: "Bosh sahifa" },
};

export const LEGAL: Record<LegalDoc, Record<Locale, LegalText>> = {
  privacy: {
    ru: {
      h1: "Политика конфиденциальности",
      lead: "FrogFlow — платформа, на которой продавцы запускают Telegram-бота, витрину и ответы в Instagram и WhatsApp. Здесь описано, какие данные мы храним и что с ними делаем.",
      sections: [
        {
          h: "Чьи это данные",
          p: [
            "Данные продавца (владельца магазина) обрабатывает FrogFlow: для входа в панель, оплаты тарифа и поддержки.",
            "Данные покупателей магазина собирает и использует продавец: он решает, что продавать, кому писать и как хранить заказы. FrogFlow хранит эти данные по поручению продавца и не использует их для своих целей.",
          ],
        },
        {
          h: "Что мы храним",
          p: [
            "О продавце: название магазина, логин, пароль в виде хеша, Telegram и контакты, которые он указал, настройки магазина, историю оплат тарифа и ИИ-баланса.",
            "О покупателях магазина: имя и идентификатор в Telegram, Instagram или WhatsApp, переписку с ботом, заказы, суммы и статусы оплат, контакты, которые покупатель сам ввёл при оформлении.",
            "Данные банковских карт мы не получаем: оплату принимают платёжные сервисы, к нам приходит только итог (сумма, номер платежа, статус).",
          ],
        },
        {
          h: "Зачем",
          p: [
            "Чтобы работали бот, витрина, выдача заказов и рассылки продавца; чтобы продавец видел заказы и деньги в панели; чтобы мы могли помочь при сбое и выставить счёт за тариф.",
            "ИИ-функции (консультант, помощник, разбор чеков) отправляют нужный текст или картинку поставщику модели только для ответа на этот запрос.",
          ],
        },
        {
          h: "Где хранятся данные и кто их видит",
          p: [
            "Данные лежат в облачной базе данных и хранилище файлов; сайт работает на облачном хостинге. Доступ к данным магазина есть у продавца и его сотрудников, которых он добавил, и у оператора платформы для поддержки.",
            "Мы передаём данные только тем сервисам, без которых функция не работает: мессенджерам (Telegram, Instagram, WhatsApp), платёжным сервисам, поставщику ИИ-модели, почтовому сервису.",
          ],
        },
        {
          h: "Файлы cookie и реклама",
          p: [
            "Для входа в панель и корзины витрины используются служебные cookie и локальное хранилище браузера. На страницах платформы может стоять счётчик рекламы Google, чтобы считать регистрации с рекламы.",
          ],
        },
        {
          h: "Сколько храним и как удалить",
          p: [
            "Данные магазина хранятся, пока магазин работает на платформе. Удалить данные отдельного покупателя можно по просьбе продавца или самого покупателя.",
            "Чтобы удалить магазин целиком или узнать, какие данные о вас хранятся, напишите нам в Telegram или WhatsApp — контакты на главной странице.",
          ],
        },
        {
          h: "Изменения",
          p: [
            "Если порядок обработки данных изменится, мы обновим эту страницу и дату редакции вверху.",
          ],
        },
      ],
    },
    kk: {
      h1: "Құпиялылық саясаты",
      lead: "FrogFlow — сатушылар Telegram-бот, витрина және Instagram мен WhatsApp-та жауаптарды іске қосатын платформа. Мұнда біз қандай деректерді сақтайтынымыз және олармен не істейтініміз жазылған.",
      sections: [
        {
          h: "Бұл кімнің деректері",
          p: [
            "Сатушының (дүкен иесінің) деректерін FrogFlow өңдейді: панельге кіру, тарифті төлеу және қолдау үшін.",
            "Дүкен сатып алушыларының деректерін сатушы жинайды және пайдаланады: не сататынын, кімге жазатынын және тапсырыстарды қалай сақтайтынын өзі шешеді. FrogFlow бұл деректерді сатушының тапсырмасы бойынша сақтайды және өз мақсатына пайдаланбайды.",
          ],
        },
        {
          h: "Біз не сақтаймыз",
          p: [
            "Сатушы туралы: дүкен атауы, логин, хеш түріндегі құпиясөз, ол көрсеткен Telegram мен байланыстар, дүкен баптаулары, тариф пен ИИ-баланс төлемдерінің тарихы.",
            "Дүкен сатып алушылары туралы: Telegram, Instagram немесе WhatsApp-тағы аты мен идентификаторы, ботпен хат алмасу, тапсырыстар, төлем сомалары мен күйлері, сатып алушы рәсімдеу кезінде өзі енгізген байланыстар.",
            "Банк карталарының деректерін біз алмаймыз: төлемді төлем сервистері қабылдайды, бізге тек нәтиже келеді (сома, төлем нөмірі, күйі).",
          ],
        },
        {
          h: "Не үшін",
          p: [
            "Бот, витрина, тапсырыстарды беру және сатушының таратылымдары жұмыс істеуі үшін; сатушы панельде тапсырыстар мен ақшаны көруі үшін; ақау болғанда көмектесу және тариф шотын шығару үшін.",
            "ИИ-функциялар (кеңесші, көмекші, чектерді тексеру) қажетті мәтінді немесе суретті модель жеткізушісіне тек осы сұраққа жауап алу үшін жібереді.",
          ],
        },
        {
          h: "Деректер қайда сақталады және оларды кім көреді",
          p: [
            "Деректер бұлттық дерекқорда және файл қоймасында сақталады; сайт бұлттық хостингте жұмыс істейді. Дүкен деректеріне сатушы мен ол қосқан қызметкерлер, сондай-ақ қолдау үшін платформа операторы қол жеткізе алады.",
            "Деректерді тек функция онсыз жұмыс істемейтін сервистерге береміз: мессенджерлерге (Telegram, Instagram, WhatsApp), төлем сервистеріне, ИИ-модель жеткізушісіне, пошта сервисіне.",
          ],
        },
        {
          h: "Cookie файлдары және жарнама",
          p: [
            "Панельге кіру және витрина себеті үшін қызметтік cookie мен браузердің жергілікті қоймасы қолданылады. Платформа беттерінде жарнамадан келген тіркелулерді санау үшін Google жарнама есептегіші тұруы мүмкін.",
          ],
        },
        {
          h: "Қанша сақтаймыз және қалай жоюға болады",
          p: [
            "Дүкен деректері дүкен платформада жұмыс істеп тұрғанша сақталады. Жеке сатып алушының деректерін сатушының немесе сатып алушының өзінің өтініші бойынша жоюға болады.",
            "Дүкенді толық жою немесе сіз туралы қандай деректер сақталғанын білу үшін бізге Telegram немесе WhatsApp арқылы жазыңыз — байланыстар басты бетте.",
          ],
        },
        {
          h: "Өзгерістер",
          p: [
            "Деректерді өңдеу тәртібі өзгерсе, біз бұл бетті және жоғарыдағы редакция күнін жаңартамыз.",
          ],
        },
      ],
    },
    en: {
      h1: "Privacy policy",
      lead: "FrogFlow is a platform where sellers run a Telegram bot, a storefront and replies in Instagram and WhatsApp. This page explains what data we keep and what we do with it.",
      sections: [
        {
          h: "Whose data it is",
          p: [
            "FrogFlow processes the seller's (shop owner's) data to let them sign in to the panel, pay for the plan and get support.",
            "The shop's customer data is collected and used by the seller: they decide what to sell, whom to message and how to keep orders. FrogFlow stores this data on the seller's behalf and does not use it for its own purposes.",
          ],
        },
        {
          h: "What we keep",
          p: [
            "About the seller: shop name, login, a hash of the password, the Telegram account and contacts they gave, shop settings, payment history for the plan and the AI balance.",
            "About the shop's customers: name and ID in Telegram, Instagram or WhatsApp, the chat with the bot, orders, payment amounts and statuses, and contacts the customer entered at checkout.",
            "We do not receive bank card details: payments are taken by payment services, and we only get the result (amount, payment number, status).",
          ],
        },
        {
          h: "Why",
          p: [
            "So that the bot, storefront, order delivery and the seller's broadcasts work; so that the seller sees orders and money in the panel; so that we can help when something breaks and bill the plan.",
            "AI features (consultant, assistant, receipt checks) send the needed text or image to the model provider only to answer that request.",
          ],
        },
        {
          h: "Where data is stored and who sees it",
          p: [
            "Data is kept in a cloud database and file storage; the site runs on cloud hosting. The seller, the staff they added, and the platform operator (for support) can access a shop's data.",
            "We share data only with services a feature cannot work without: messengers (Telegram, Instagram, WhatsApp), payment services, the AI model provider and the email service.",
          ],
        },
        {
          h: "Cookies and ads",
          p: [
            "Sign-in to the panel and the storefront cart use technical cookies and the browser's local storage. Platform pages may carry a Google Ads tag to count sign-ups that came from ads.",
          ],
        },
        {
          h: "How long we keep it and how to delete it",
          p: [
            "Shop data is kept while the shop runs on the platform. A single customer's data can be deleted at the request of the seller or the customer.",
            "To delete a whole shop or find out what data we keep about you, message us in Telegram or WhatsApp — the contacts are on the home page.",
          ],
        },
        {
          h: "Changes",
          p: [
            "If the way we handle data changes, we will update this page and the date at the top.",
          ],
        },
      ],
    },
    uz: {
      h1: "Maxfiylik siyosati",
      lead: "FrogFlow — sotuvchilar Telegram-bot, vitrina va Instagram hamda WhatsApp’dagi javoblarni ishga tushiradigan platforma. Bu yerda qaysi ma’lumotlarni saqlashimiz va ular bilan nima qilishimiz yozilgan.",
      sections: [
        {
          h: "Bu kimning ma’lumotlari",
          p: [
            "Sotuvchining (do‘kon egasining) ma’lumotlarini FrogFlow qayta ishlaydi: panelga kirish, tarifni to‘lash va yordam uchun.",
            "Do‘kon xaridorlarining ma’lumotlarini sotuvchi to‘playdi va ishlatadi: nima sotish, kimga yozish va buyurtmalarni qanday saqlashni o‘zi hal qiladi. FrogFlow bu ma’lumotlarni sotuvchining topshirig‘i bilan saqlaydi va o‘z maqsadlarida ishlatmaydi.",
          ],
        },
        {
          h: "Biz nimani saqlaymiz",
          p: [
            "Sotuvchi haqida: do‘kon nomi, login, xesh ko‘rinishidagi parol, u ko‘rsatgan Telegram va kontaktlar, do‘kon sozlamalari, tarif va IIdan foydalanish balansi to‘lovlari tarixi.",
            "Do‘kon xaridorlari haqida: Telegram, Instagram yoki WhatsApp’dagi ismi va identifikatori, bot bilan yozishmalar, buyurtmalar, to‘lov summalari va holatlari, xaridor rasmiylashtirishda o‘zi kiritgan kontaktlar.",
            "Bank kartalari ma’lumotlarini biz olmaymiz: to‘lovni to‘lov xizmatlari qabul qiladi, bizga faqat natija keladi (summa, to‘lov raqami, holati).",
          ],
        },
        {
          h: "Nima uchun",
          p: [
            "Bot, vitrina, buyurtmalarni berish va sotuvchining xabar tarqatishlari ishlashi uchun; sotuvchi panelda buyurtmalar va pullarni ko‘rishi uchun; nosozlikda yordam berish va tarif hisobini chiqarish uchun.",
            "II funksiyalari (maslahatchi, yordamchi, cheklarni tekshirish) kerakli matn yoki rasmni model yetkazib beruvchisiga faqat shu so‘rovga javob olish uchun yuboradi.",
          ],
        },
        {
          h: "Ma’lumotlar qayerda saqlanadi va ularni kim ko‘radi",
          p: [
            "Ma’lumotlar bulutli ma’lumotlar bazasi va fayl omborida saqlanadi; sayt bulutli xostingda ishlaydi. Do‘kon ma’lumotlariga sotuvchi va u qo‘shgan xodimlar, shuningdek yordam uchun platforma operatori kira oladi.",
            "Ma’lumotlarni faqat funksiya ularsiz ishlamaydigan xizmatlarga beramiz: messenjerlar (Telegram, Instagram, WhatsApp), to‘lov xizmatlari, II model yetkazib beruvchisi, pochta xizmati.",
          ],
        },
        {
          h: "Cookie fayllari va reklama",
          p: [
            "Panelga kirish va vitrina savati uchun xizmat cookie’lari va brauzerning mahalliy xotirasi ishlatiladi. Platforma sahifalarida reklamadan kelgan ro‘yxatdan o‘tishlarni hisoblash uchun Google reklama hisoblagichi turishi mumkin.",
          ],
        },
        {
          h: "Qancha saqlaymiz va qanday o‘chirish mumkin",
          p: [
            "Do‘kon ma’lumotlari do‘kon platformada ishlab turgan vaqtgacha saqlanadi. Alohida xaridorning ma’lumotlarini sotuvchi yoki xaridorning o‘zi so‘rovi bilan o‘chirish mumkin.",
            "Do‘konni butunlay o‘chirish yoki siz haqingizda qanday ma’lumotlar saqlanayotganini bilish uchun bizga Telegram yoki WhatsApp’da yozing — kontaktlar bosh sahifada.",
          ],
        },
        {
          h: "O‘zgarishlar",
          p: [
            "Ma’lumotlarni qayta ishlash tartibi o‘zgarsa, bu sahifani va yuqoridagi tahrir sanasini yangilaymiz.",
          ],
        },
      ],
    },
  },
  terms: {
    ru: {
      h1: "Условия использования",
      lead: "Эти условия действуют между FrogFlow и продавцом, который открывает магазин на платформе. Регистрируясь, продавец с ними соглашается.",
      sections: [
        {
          h: "Что даёт платформа",
          p: [
            "Telegram-бота магазина, витрину на сайте, ответы в Instagram и WhatsApp, приём заказов и оплат, выдачу товаров и панель продавца — в объёме выбранного тарифа. Состав тарифов и цены указаны на главной странице.",
          ],
        },
        {
          h: "Оплата",
          p: [
            "Тариф оплачивается помесячно или сразу за несколько месяцев; за подключение может взиматься разовая плата — она указана в тарифах. При оплате от трёх месяцев подключение бесплатно.",
            "ИИ-функции (консультант, ИИ-помощник) тратят ИИ-баланс магазина, который пополняется отдельно. Если баланс закончился, ИИ-функции останавливаются, остальной магазин работает.",
          ],
        },
        {
          h: "Ответственность продавца",
          p: [
            "Продавец сам отвечает за товары, цены, тексты, рассылки и выполнение заказов, а также за свою оферту и политику для покупателей (их можно опубликовать в настройках магазина).",
            "Продавец не использует платформу для запрещённых товаров, спама и обмана покупателей. Такие магазины мы вправе остановить.",
          ],
        },
        {
          h: "Деньги покупателей",
          p: [
            "Оплаты покупателей поступают продавцу через подключённые им платёжные сервисы или переводом напрямую. FrogFlow не держит деньги покупателей и не отвечает за расчёты продавца с ними.",
          ],
        },
        {
          h: "Доступность",
          p: [
            "Мы стараемся, чтобы платформа работала без перерывов, и предупреждаем о плановых работах. Мессенджеры и платёжные сервисы — сторонние системы: их сбои и ограничения от нас не зависят.",
          ],
        },
        {
          h: "Отказ от услуги",
          p: [
            "Продавец может отказаться от платформы в любой момент; оплаченный период доработает до конца. По запросу мы выгрузим заказы и покупателей магазина и удалим данные.",
          ],
        },
        {
          h: "Связь и изменения",
          p: [
            "Вопросы и претензии — в Telegram или WhatsApp, контакты на главной. Об изменении условий мы сообщаем заранее; дата редакции стоит вверху страницы.",
          ],
        },
      ],
    },
    kk: {
      h1: "Пайдалану шарттары",
      lead: "Бұл шарттар FrogFlow мен платформада дүкен ашатын сатушы арасында қолданылады. Тіркелу арқылы сатушы оларға келіседі.",
      sections: [
        {
          h: "Платформа не береді",
          p: [
            "Дүкеннің Telegram-боты, сайттағы витрина, Instagram мен WhatsApp-та жауаптар, тапсырыстар мен төлемдерді қабылдау, тауарларды беру және сатушы панелі — таңдалған тариф көлемінде. Тарифтердің құрамы мен бағасы басты бетте көрсетілген.",
          ],
        },
        {
          h: "Төлем",
          p: [
            "Тариф ай сайын немесе бірден бірнеше айға төленеді; қосу үшін бір реттік төлем алынуы мүмкін — ол тарифтерде көрсетілген. Үш айдан бастап төлегенде қосу тегін.",
            "ИИ-функциялар (кеңесші, ИИ-көмекші) дүкеннің бөлек толтырылатын ИИ-балансын жұмсайды. Баланс таусылса, ИИ-функциялар тоқтайды, дүкеннің қалғаны жұмыс істейді.",
          ],
        },
        {
          h: "Сатушының жауапкершілігі",
          p: [
            "Сатушы тауарлар, бағалар, мәтіндер, таратылымдар және тапсырыстарды орындау үшін, сондай-ақ сатып алушыларға арналған өз офертасы мен саясаты үшін өзі жауап береді (оларды дүкен баптауларында жариялауға болады).",
            "Сатушы платформаны тыйым салынған тауарлар, спам және сатып алушыларды алдау үшін пайдаланбайды. Мұндай дүкендерді тоқтатуға құқығымыз бар.",
          ],
        },
        {
          h: "Сатып алушылардың ақшасы",
          p: [
            "Сатып алушылардың төлемдері сатушыға ол қосқан төлем сервистері арқылы немесе тікелей аударыммен түседі. FrogFlow сатып алушылардың ақшасын ұстамайды және сатушының олармен есеп айырысуына жауап бермейді.",
          ],
        },
        {
          h: "Қолжетімділік",
          p: [
            "Платформаның үзіліссіз жұмыс істеуіне тырысамыз және жоспарлы жұмыстар туралы алдын ала ескертеміз. Мессенджерлер мен төлем сервистері — бөгде жүйелер: олардың ақаулары мен шектеулері бізге байланысты емес.",
          ],
        },
        {
          h: "Қызметтен бас тарту",
          p: [
            "Сатушы платформадан кез келген уақытта бас тарта алады; төленген кезең соңына дейін жұмыс істейді. Сұрау бойынша дүкеннің тапсырыстары мен сатып алушыларын жүктеп беріп, деректерді жоямыз.",
          ],
        },
        {
          h: "Байланыс және өзгерістер",
          p: [
            "Сұрақтар мен шағымдар — Telegram немесе WhatsApp арқылы, байланыстар басты бетте. Шарттардың өзгеруі туралы алдын ала хабарлаймыз; редакция күні беттің жоғарғы жағында.",
          ],
        },
      ],
    },
    en: {
      h1: "Terms of use",
      lead: "These terms apply between FrogFlow and a seller who opens a shop on the platform. By signing up, the seller accepts them.",
      sections: [
        {
          h: "What the platform provides",
          p: [
            "A Telegram bot for the shop, a storefront on the site, replies in Instagram and WhatsApp, order and payment intake, product delivery and the seller panel — within the chosen plan. Plan contents and prices are shown on the home page.",
          ],
        },
        {
          h: "Payment",
          p: [
            "The plan is paid monthly or for several months at once; a one-off setup fee may apply and is listed with the plans. When paying for three months or more, setup is free.",
            "AI features (consultant, AI assistant) spend the shop's AI balance, which is topped up separately. When the balance runs out, AI features stop and the rest of the shop keeps working.",
          ],
        },
        {
          h: "Seller's responsibility",
          p: [
            "The seller is responsible for products, prices, texts, broadcasts and fulfilling orders, and for their own offer and policy for customers (these can be published in the shop settings).",
            "The seller does not use the platform for prohibited goods, spam or deceiving customers. We may suspend such shops.",
          ],
        },
        {
          h: "Customers' money",
          p: [
            "Customer payments go to the seller through the payment services they connected or by direct transfer. FrogFlow does not hold customers' money and is not responsible for the seller's settlements with them.",
          ],
        },
        {
          h: "Availability",
          p: [
            "We aim to keep the platform running without interruptions and announce planned maintenance in advance. Messengers and payment services are third-party systems: their outages and limits are outside our control.",
          ],
        },
        {
          h: "Cancelling",
          p: [
            "The seller can leave the platform at any time; the paid period runs to its end. On request we export the shop's orders and customers and delete the data.",
          ],
        },
        {
          h: "Contact and changes",
          p: [
            "Questions and complaints go to Telegram or WhatsApp, contacts on the home page. We announce changes to these terms in advance; the version date is at the top of the page.",
          ],
        },
      ],
    },
    uz: {
      h1: "Foydalanish shartlari",
      lead: "Bu shartlar FrogFlow va platformada do‘kon ochadigan sotuvchi o‘rtasida amal qiladi. Ro‘yxatdan o‘tib, sotuvchi ularga rozilik bildiradi.",
      sections: [
        {
          h: "Platforma nima beradi",
          p: [
            "Do‘konning Telegram-boti, saytdagi vitrina, Instagram va WhatsApp’dagi javoblar, buyurtma va to‘lovlarni qabul qilish, tovarlarni berish va sotuvchi paneli — tanlangan tarif hajmida. Tariflar tarkibi va narxlari bosh sahifada ko‘rsatilgan.",
          ],
        },
        {
          h: "To‘lov",
          p: [
            "Tarif har oy yoki bir necha oyga birdaniga to‘lanadi; ulash uchun bir martalik to‘lov olinishi mumkin — u tariflarda ko‘rsatilgan. Uch oydan boshlab to‘langanda ulash bepul.",
            "II funksiyalari (maslahatchi, II yordamchi) do‘konning alohida to‘ldiriladigan II balansini sarflaydi. Balans tugasa, II funksiyalari to‘xtaydi, do‘konning qolgan qismi ishlayveradi.",
          ],
        },
        {
          h: "Sotuvchining javobgarligi",
          p: [
            "Sotuvchi tovarlar, narxlar, matnlar, xabar tarqatishlar va buyurtmalarni bajarish uchun, shuningdek xaridorlar uchun o‘z ofertasi va siyosati uchun o‘zi javob beradi (ularni do‘kon sozlamalarida e’lon qilish mumkin).",
            "Sotuvchi platformadan taqiqlangan tovarlar, spam va xaridorlarni aldash uchun foydalanmaydi. Bunday do‘konlarni to‘xtatishga haqlimiz.",
          ],
        },
        {
          h: "Xaridorlarning pullari",
          p: [
            "Xaridorlarning to‘lovlari sotuvchiga u ulagan to‘lov xizmatlari orqali yoki to‘g‘ridan-to‘g‘ri o‘tkazma bilan tushadi. FrogFlow xaridorlarning pulini ushlab turmaydi va sotuvchining ular bilan hisob-kitobi uchun javob bermaydi.",
          ],
        },
        {
          h: "Mavjudlik",
          p: [
            "Platforma uzluksiz ishlashiga harakat qilamiz va rejali ishlar haqida oldindan ogohlantiramiz. Messenjerlar va to‘lov xizmatlari — tashqi tizimlar: ularning nosozliklari va cheklovlari bizga bog‘liq emas.",
          ],
        },
        {
          h: "Xizmatdan voz kechish",
          p: [
            "Sotuvchi platformadan istalgan vaqtda voz kechishi mumkin; to‘langan davr oxirigacha ishlaydi. So‘rov bo‘yicha do‘kon buyurtmalari va xaridorlarini yuklab beramiz va ma’lumotlarni o‘chiramiz.",
          ],
        },
        {
          h: "Aloqa va o‘zgarishlar",
          p: [
            "Savol va da’volar — Telegram yoki WhatsApp orqali, kontaktlar bosh sahifada. Shartlar o‘zgarishi haqida oldindan xabar beramiz; tahrir sanasi sahifa yuqorisida.",
          ],
        },
      ],
    },
  },
};
