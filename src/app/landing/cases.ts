/** Тело кейсов клиентов (/cases/<клиент>); лёгкая часть — ./cases-links. */
import type { Locale } from "@/core/i18n/locale";
import type { CaseSlug } from "./cases-links";

export type CaseText = {
  h1: string;
  lead: string;
  /** Что работает у клиента: короткие пункты. */
  setup: string[];
  sections: Array<{ h: string; p: string[] }>;
};

export const CASES_UI: Record<
  Locale,
  { setup: string; asOf: string; others: string; cta: string }
> = {
  ru: {
    setup: "Что работает",
    asOf: "Цифры на",
    others: "Другие кейсы",
    cta: "Запустить такой же магазин",
  },
  kk: {
    setup: "Не жұмыс істейді",
    asOf: "Сандар күні",
    others: "Басқа кейстер",
    cta: "Осындай дүкен ашу",
  },
  en: {
    setup: "What runs",
    asOf: "Figures as of",
    others: "Other cases",
    cta: "Launch a shop like this",
  },
  uz: {
    setup: "Nima ishlaydi",
    asOf: "Raqamlar sanasi",
    others: "Boshqa keyslar",
    cta: "Shunday do‘kon ochish",
  },
};

export const CASES: Record<CaseSlug, Record<Locale, CaseText>> = {
  aateach: {
    ru: {
      h1: "AATeach: материалы для педагогов продаются сами в Telegram и Instagram",
      lead: "AATeach продаёт дидактику и методические материалы для педагогов. Магазин работает на FrogFlow: Telegram-бот с каталогом и ответы в Instagram Direct на комментарии.",
      setup: [
        "Telegram-бот с каталогом материалов",
        "Ответ в Direct на комментарий под постом",
        "Оплата переводом с проверкой чека и онлайн-касса для карт",
        "Автоматическая выдача файлов после оплаты",
      ],
      sections: [
        {
          h: "Задача",
          p: [
            "Материалов сотни, покупатели пишут в разное время суток, а каждый заказ раньше нужно было принять, проверить оплату и отправить файл вручную.",
          ],
        },
        {
          h: "Как устроено",
          p: [
            "Покупатель находит материал в каталоге бота или пишет комментарий под постом в Instagram и сразу получает сообщение в Direct. Бот создаёт заказ и присылает реквизиты.",
            "При переводе бот сверяет чек, а владелица подтверждает поступление одной кнопкой. Оплату картой подтверждает онлайн-касса. Файл уходит покупателю сразу после подтверждения, в том числе ночью.",
          ],
        },
        {
          h: "Что получилось",
          p: [
            "Заказы, покупатели и деньги собраны в одной панели, а выдача файлов не требует участия владелицы. Цифры магазина — в блоке справа.",
          ],
        },
      ],
    },
    kk: {
      h1: "AATeach: педагогтерге арналған материалдар Telegram мен Instagram-да өзі сатылады",
      lead: "AATeach педагогтерге арналған дидактика мен әдістемелік материалдарды сатады. Дүкен FrogFlow-да жұмыс істейді: каталогы бар Telegram-бот және Instagram Direct-те пікірлерге жауап.",
      setup: [
        "Материалдар каталогы бар Telegram-бот",
        "Пост астындағы пікірге Direct-те жауап",
        "Чекті тексеретін аударым және карталарға онлайн-касса",
        "Төлемнен кейін файлдарды автоматты беру",
      ],
      sections: [
        {
          h: "Міндет",
          p: [
            "Материалдар жүздеген, сатып алушылар тәуліктің әр уақытында жазады, ал бұрын әр тапсырысты қабылдап, төлемді тексеріп, файлды қолмен жіберу керек еді.",
          ],
        },
        {
          h: "Қалай құрылған",
          p: [
            "Сатып алушы материалды бот каталогынан табады немесе Instagram-дағы пост астына пікір жазып, бірден Direct-ке хабар алады. Бот тапсырыс жасап, деректемелерді жібереді.",
            "Аударымда бот чекті салыстырады, ал иесі түскен ақшаны бір батырмамен растайды. Карта төлемін онлайн-касса растайды. Файл расталған соң бірден, түнде де, сатып алушыға кетеді.",
          ],
        },
        {
          h: "Нәтиже",
          p: [
            "Тапсырыстар, сатып алушылар және ақша бір панельде, ал файлдарды беру иесінің қатысуын қажет етпейді. Дүкен сандары — оң жақтағы блокта.",
          ],
        },
      ],
    },
    en: {
      h1: "AATeach: teaching materials that sell themselves in Telegram and Instagram",
      lead: "AATeach sells teaching and methodology materials for teachers. The shop runs on FrogFlow: a Telegram bot with a catalog and replies in Instagram Direct to comments.",
      setup: [
        "Telegram bot with a materials catalog",
        "Direct reply to a comment under a post",
        "Transfer with receipt check and an online checkout for cards",
        "Automatic file delivery after payment",
      ],
      sections: [
        {
          h: "The problem",
          p: [
            "There are hundreds of materials, buyers write at any hour, and every order used to be taken, checked for payment and sent by hand.",
          ],
        },
        {
          h: "How it works",
          p: [
            "A buyer finds a material in the bot catalog or comments under an Instagram post and immediately gets a Direct message. The bot creates an order and sends the payment details.",
            "For a transfer the bot checks the receipt and the owner confirms the money with one button. Card payments are confirmed by the online checkout. The file goes to the buyer right after confirmation, at night too.",
          ],
        },
        {
          h: "The result",
          p: [
            "Orders, customers and money are in one panel, and file delivery needs no work from the owner. The shop's figures are in the box on the side.",
          ],
        },
      ],
    },
    uz: {
      h1: "AATeach: o‘qituvchilar uchun materiallar Telegram va Instagram’da o‘zi sotiladi",
      lead: "AATeach o‘qituvchilar uchun didaktika va metodik materiallar sotadi. Do‘kon FrogFlow’da ishlaydi: katalogli Telegram-bot va Instagram Direct’da izohlarga javob.",
      setup: [
        "Materiallar katalogi bilan Telegram-bot",
        "Post ostidagi izohga Direct’da javob",
        "Chek tekshiriladigan o‘tkazma va kartalar uchun onlayn-kassa",
        "To‘lovdan keyin fayllarni avtomatik berish",
      ],
      sections: [
        {
          h: "Vazifa",
          p: [
            "Materiallar yuzlab, xaridorlar sutkaning istalgan vaqtida yozadi, ilgari esa har bir buyurtmani qabul qilish, to‘lovni tekshirish va faylni qo‘lda yuborish kerak edi.",
          ],
        },
        {
          h: "Qanday tuzilgan",
          p: [
            "Xaridor materialni bot katalogidan topadi yoki Instagram’dagi post ostiga izoh yozib, darhol Direct’ga xabar oladi. Bot buyurtma yaratadi va rekvizitlarni yuboradi.",
            "O‘tkazmada bot chekni solishtiradi, egasi esa tushumni bitta tugma bilan tasdiqlaydi. Karta to‘lovini onlayn-kassa tasdiqlaydi. Fayl tasdiqdan so‘ng darhol, tunda ham, xaridorga ketadi.",
          ],
        },
        {
          h: "Natija",
          p: [
            "Buyurtmalar, xaridorlar va pullar bitta panelda, fayllarni berish esa egasining ishtirokini talab qilmaydi. Do‘kon raqamlari — yon tomondagi blokda.",
          ],
        },
      ],
    },
  },
  bovi: {
    ru: {
      h1: "BOVI: ИИ-консультант отвечает покупателям в Instagram Direct",
      lead: "BOVI продаёт домашний текстиль. На FrogFlow у магазина работает ИИ-консультант: он отвечает на вопросы в Instagram Direct и подсказывает товары с сайта магазина.",
      setup: [
        "ИИ-консультант в Instagram Direct",
        "Ответы по анкете продавца: оплата, доставка, условия",
        "Подбор товаров и ссылки на сайт магазина",
        "Все переписки в панели, продавец может вмешаться",
      ],
      sections: [
        {
          h: "Задача",
          p: [
            "В Direct приходит много одинаковых вопросов: размеры, ткань, цена, доставка. Отвечать на каждый вручную долго, а покупатель уходит, если ждёт ответа.",
          ],
        },
        {
          h: "Как устроено",
          p: [
            "Консультант отвечает в Direct сразу. Условия оплаты и доставки он берёт только из анкеты, которую заполнил продавец, и не придумывает своих.",
            "Когда покупатель готов выбрать, консультант подсказывает товары и даёт ссылку на сайт магазина. Продавец видит все переписки в панели и может ответить сам.",
          ],
        },
        {
          h: "Что получилось",
          p: [
            "Покупатели получают ответ без ожидания в любое время, а продавец тратит время только на те разговоры, где нужен человек. Цифры — в блоке справа.",
          ],
        },
      ],
    },
    kk: {
      h1: "BOVI: ЖИ-кеңесші Instagram Direct-те сатып алушыларға жауап береді",
      lead: "BOVI үй тоқыма бұйымдарын сатады. FrogFlow-да дүкенде ЖИ-кеңесші жұмыс істейді: ол Instagram Direct-тегі сұрақтарға жауап беріп, дүкен сайтындағы тауарларды ұсынады.",
      setup: [
        "Instagram Direct-тегі ЖИ-кеңесші",
        "Сатушы сауалнамасы бойынша жауаптар: төлем, жеткізу, шарттар",
        "Тауар таңдау және дүкен сайтына сілтемелер",
        "Барлық хат алмасу панельде, сатушы араласа алады",
      ],
      sections: [
        {
          h: "Міндет",
          p: [
            "Direct-ке бірдей сұрақтар көп келеді: өлшем, мата, баға, жеткізу. Әрқайсысына қолмен жауап беру ұзақ, ал сатып алушы жауап күтсе кетіп қалады.",
          ],
        },
        {
          h: "Қалай құрылған",
          p: [
            "Кеңесші Direct-те бірден жауап береді. Төлем мен жеткізу шарттарын тек сатушы толтырған сауалнамадан алады және өзінен ойлап таппайды.",
            "Сатып алушы таңдауға дайын болғанда, кеңесші тауарларды ұсынып, дүкен сайтына сілтеме береді. Сатушы барлық хат алмасуды панельде көріп, өзі жауап бере алады.",
          ],
        },
        {
          h: "Нәтиже",
          p: [
            "Сатып алушылар кез келген уақытта күтпей жауап алады, ал сатушы уақытын тек адам керек әңгімелерге жұмсайды. Сандар — оң жақтағы блокта.",
          ],
        },
      ],
    },
    en: {
      h1: "BOVI: an AI consultant answers buyers in Instagram Direct",
      lead: "BOVI sells home textiles. On FrogFlow the shop runs an AI consultant that answers questions in Instagram Direct and suggests products from the shop's website.",
      setup: [
        "AI consultant in Instagram Direct",
        "Answers from the seller's questionnaire: payment, delivery, terms",
        "Product suggestions and links to the shop's site",
        "All chats in the panel, the seller can step in",
      ],
      sections: [
        {
          h: "The problem",
          p: [
            "Direct gets many similar questions: sizes, fabric, price, delivery. Answering each by hand takes long, and buyers leave if they wait.",
          ],
        },
        {
          h: "How it works",
          p: [
            "The consultant replies in Direct at once. It takes payment and delivery terms only from the questionnaire the seller filled in and does not make up its own.",
            "When the buyer is ready to choose, the consultant suggests products and links to the shop's site. The seller sees every chat in the panel and can reply in person.",
          ],
        },
        {
          h: "The result",
          p: [
            "Buyers get an answer without waiting at any hour, and the seller spends time only on conversations that need a person. The figures are in the box on the side.",
          ],
        },
      ],
    },
    uz: {
      h1: "BOVI: AI-maslahatchi Instagram Direct’da xaridorlarga javob beradi",
      lead: "BOVI uy to‘qimachiligi sotadi. FrogFlow’da do‘konda AI-maslahatchi ishlaydi: u Instagram Direct’dagi savollarga javob beradi va do‘kon saytidagi tovarlarni taklif qiladi.",
      setup: [
        "Instagram Direct’dagi AI-maslahatchi",
        "Sotuvchi anketasi bo‘yicha javoblar: to‘lov, yetkazish, shartlar",
        "Tovar tanlash va do‘kon saytiga havolalar",
        "Barcha yozishmalar panelda, sotuvchi aralashishi mumkin",
      ],
      sections: [
        {
          h: "Vazifa",
          p: [
            "Direct’ga bir xil savollar ko‘p keladi: o‘lcham, mato, narx, yetkazish. Har biriga qo‘lda javob berish uzoq, xaridor esa kutsa ketib qoladi.",
          ],
        },
        {
          h: "Qanday tuzilgan",
          p: [
            "Maslahatchi Direct’da darhol javob beradi. To‘lov va yetkazish shartlarini faqat sotuvchi to‘ldirgan anketadan oladi va o‘zidan to‘qimaydi.",
            "Xaridor tanlashga tayyor bo‘lganda, maslahatchi tovarlarni taklif qiladi va do‘kon saytiga havola beradi. Sotuvchi barcha yozishmalarni panelda ko‘radi va o‘zi javob bera oladi.",
          ],
        },
        {
          h: "Natija",
          p: [
            "Xaridorlar istalgan vaqtda kutmasdan javob oladi, sotuvchi esa vaqtini faqat odam kerak bo‘lgan suhbatlarga sarflaydi. Raqamlar — yon tomondagi blokda.",
          ],
        },
      ],
    },
  },
};
