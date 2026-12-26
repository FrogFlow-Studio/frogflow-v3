import type { BotSpec, Lang } from "../spec";

/**
 * Готовые боты: с них начинают без ИИ, в том числе на бесплатной неделе. Места, которые знает
 * только владелец, помечены ‹так›: их находит blanks(), и запуск ждёт, пока их заполнят.
 */
export const TEMPLATE_IDS = [
  "booking",
  "requests",
  "survey",
  "tickets",
  "shop",
  "hall",
  "blank",
] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
type Locale = "ru" | "kk" | "en" | "uz";

export interface TemplateOptions {
  /** Язык панели владельца: бот говорит на нём и на втором языке из пары. */
  locale: Locale;
  name: string;
  /** Часовой пояс магазина вида "+05:00": по нему бот показывает время записи. */
  utcOffset: string;
}

const PAIR: Record<Locale, Lang[]> = {
  ru: ["ru", "kk"],
  kk: ["kk", "ru"],
  uz: ["uz", "ru"],
  en: ["en", "ru"],
};

type Four = Record<Locale, string>;
const t = (ru: string, kk: string, en: string, uz: string): Four => ({ ru, kk, en, uz });

const PHONE = t(
  "Ваш телефон? Нажмите кнопку или напишите номер.",
  "Телефоныңыз? Батырманы басыңыз немесе нөмірді жазыңыз.",
  "Your phone number? Press the button or type it.",
  "Telefoningiz? Tugmani bosing yoki raqamni yozing.",
);
const NAME = t("Как вас зовут?", "Атыңыз кім?", "What is your name?", "Ismingiz nima?");
const HUMAN = t("Написать человеку", "Адамға жазу", "Message a person", "Odamga yozish");
const HANDOFF = {
  type: "handoff",
  text: t(
    "Напишите вопрос, вам ответит человек.",
    "Сұрағыңызды жазыңыз, сізге адам жауап береді.",
    "Type your question, a person will reply.",
    "Savolingizni yozing, sizga odam javob beradi.",
  ),
};
const L = {
  name: t("Имя", "Аты", "Name", "Ism"),
  phone: t("Телефон", "Телефон", "Phone", "Telefon"),
  title: t("Название", "Атауы", "Title", "Nomi"),
  price: t("Цена", "Бағасы", "Price", "Narxi"),
};

const SPECS: Record<TemplateId, (o: TemplateOptions) => Record<string, unknown>> = {
  booking: (o) => ({
    tables: {
      services: {
        label: t("Услуги", "Қызметтер", "Services", "Xizmatlar"),
        fields: {
          name: { type: "text", label: L.title, required: true },
          price: { type: "money", label: L.price },
          minutes: {
            type: "number",
            label: t("Минут", "Минут", "Minutes", "Daqiqa"),
          },
        },
        rows: [
          {
            name: pick(o, t("Стрижка", "Шаш қию", "Haircut", "Soch olish")),
            price: 5000,
            minutes: 60,
          },
          {
            name: pick(o, t("Маникюр", "Маникюр", "Manicure", "Manikyur")),
            price: 7000,
            minutes: 90,
          },
        ],
      },
      bookings: {
        label: t("Записи", "Жазылулар", "Bookings", "Yozuvlar"),
        fields: {
          date: { type: "text", label: t("День", "Күні", "Day", "Kun") },
          time: { type: "text", label: t("Время", "Уақыты", "Time", "Vaqt") },
          service: { type: "text", label: t("Услуга", "Қызмет", "Service", "Xizmat") },
        },
      },
      clients: {
        label: t("Клиенты", "Клиенттер", "Clients", "Mijozlar"),
        fields: {
          name: { type: "text", label: L.name },
          phone: { type: "phone", label: L.phone },
          visit: { type: "text", label: t("Запись", "Жазылу", "Booking", "Yozuv") },
        },
      },
    },
    steps: {
      hello: {
        type: "message",
        text: t(
          "Здравствуйте! Здесь можно записаться за минуту.",
          "Сәлеметсіз бе! Мұнда бір минутта жазылуға болады.",
          "Hello! You can book a visit here in a minute.",
          "Assalomu alaykum! Bu yerda bir daqiqada yozilish mumkin.",
        ),
        buttons: [
          { text: t("Записаться", "Жазылу", "Book a visit", "Yozilish"), go: "service" },
          {
            text: t("Мои записи", "Менің жазылуларым", "My bookings", "Mening yozuvlarim"),
            go: "mine",
          },
          { text: t("Адрес", "Мекенжай", "Address", "Manzil"), go: "address" },
          { text: HUMAN, go: "human" },
        ],
      },
      mine: { type: "block", block: "booking.mine", next: "hello" },
      service: {
        type: "pick",
        text: t(
          "Что вас интересует?",
          "Сізге не қызық?",
          "What would you like?",
          "Sizni nima qiziqtiradi?",
        ),
        from: "services",
        label: "name",
        saveAs: "service",
        next: "slot",
      },
      slot: {
        type: "block",
        block: "booking.slots",
        params: {
          table: "bookings",
          service: "service",
          durationField: "minutes",
          durationMinutes: 60,
          stepMinutes: 30,
          workDays: [1, 2, 3, 4, 5, 6],
          open: "10:00",
          close: "19:00",
          daysAhead: 7,
          utcOffset: o.utcOffset,
        },
        next: "name",
      },
      name: { type: "ask", text: NAME, input: "text", saveAs: "name", next: "phone" },
      phone: { type: "ask", text: PHONE, input: "phone", saveAs: "phone", next: "save_client" },
      save_client: {
        type: "save",
        table: "clients",
        values: {
          name: "{name}",
          phone: "{phone}",
          visit: "{service.name}, {booking.date} {booking.time}",
        },
        next: "notify",
      },
      notify: {
        type: "notify_owner",
        text: t(
          "Новая запись: {service.name}, {booking.date} в {booking.time}. {name}, {phone}",
          "Жаңа жазылу: {service.name}, {booking.date}, {booking.time}. {name}, {phone}",
          "New booking: {service.name}, {booking.date} at {booking.time}. {name}, {phone}",
          "Yangi yozuv: {service.name}, {booking.date}, {booking.time}. {name}, {phone}",
        ),
        next: "remind_later",
      },
      remind_later: {
        type: "schedule",
        at: "{booking.starts_at}",
        offsetMinutes: -120,
        run: "reminder",
        next: "done",
      },
      reminder: {
        type: "end",
        text: t(
          "Напоминаем: сегодня в {booking.time} ждём вас, {service.name}.",
          "Еске саламыз: бүгін сағат {booking.time} сізді күтеміз, {service.name}.",
          "A reminder: we expect you today at {booking.time}, {service.name}.",
          "Eslatamiz: bugun soat {booking.time} da sizni kutamiz, {service.name}.",
        ),
      },
      done: {
        type: "end",
        text: t(
          "Вы записаны: {service.name}, {booking.date} в {booking.time}. За два часа напомним.",
          "Сіз жазылдыңыз: {service.name}, {booking.date}, {booking.time}. Екі сағат бұрын еске саламыз.",
          "You are booked: {service.name}, {booking.date} at {booking.time}. We will remind you two hours before.",
          "Siz yozildingiz: {service.name}, {booking.date}, {booking.time}. Ikki soat oldin eslatamiz.",
        ),
      },
      address: {
        type: "message",
        text: t(
          "Мы находимся здесь: ‹ваш адрес›",
          "Біздің мекенжай: ‹мекенжайыңыз›",
          "You can find us here: ‹your address›",
          "Manzilimiz: ‹manzilingiz›",
        ),
        next: "hello",
      },
      human: HANDOFF,
    },
  }),

  requests: () => ({
    tables: {
      requests: {
        label: t("Заявки", "Өтінімдер", "Requests", "Arizalar"),
        fields: {
          problem: {
            type: "text",
            label: t("Что случилось", "Не болды", "Problem", "Muammo"),
          },
          address: { type: "text", label: t("Адрес", "Мекенжай", "Address", "Manzil") },
          name: { type: "text", label: L.name },
          phone: { type: "phone", label: L.phone },
        },
      },
    },
    steps: {
      hello: {
        type: "message",
        text: t(
          "Здравствуйте! Опишите поломку, и мастер свяжется с вами.",
          "Сәлеметсіз бе! Ақауды сипаттаңыз, шебер сізбен хабарласады.",
          "Hello! Tell us what is broken and a technician will contact you.",
          "Assalomu alaykum! Nosozlikni yozing, usta siz bilan bog'lanadi.",
        ),
        buttons: [
          {
            text: t("Оставить заявку", "Өтінім қалдыру", "Leave a request", "Ariza qoldirish"),
            go: "problem",
          },
          { text: HUMAN, go: "human" },
        ],
      },
      problem: {
        type: "ask",
        text: t("Что случилось?", "Не болды?", "What happened?", "Nima bo'ldi?"),
        input: "text",
        saveAs: "problem",
        next: "photo_question",
      },
      photo_question: {
        type: "message",
        text: t(
          "Есть фото поломки? С ним мастер быстрее поймёт, что взять с собой.",
          "Ақаудың фотосы бар ма? Онымен шебер не алу керегін тез түсінеді.",
          "Do you have a photo? It helps the technician know what to bring.",
          "Nosozlik surati bormi? U bilan usta nima olishni tez tushunadi.",
        ),
        buttons: [
          {
            text: t("Пришлю фото", "Фото жіберемін", "I will send a photo", "Surat yuboraman"),
            go: "photo",
          },
          { text: t("Без фото", "Фотосыз", "No photo", "Suratsiz"), go: "address" },
        ],
      },
      photo: {
        type: "ask",
        text: t(
          "Пришлите одно фото.",
          "Бір фото жіберіңіз.",
          "Send one photo.",
          "Bitta surat yuboring.",
        ),
        input: "photo",
        saveAs: "photo",
        next: "address",
      },
      address: {
        type: "ask",
        text: t(
          "Куда приехать? Улица, дом, квартира.",
          "Қайда келу керек? Көше, үй, пәтер.",
          "Where should we come? Street, building, flat.",
          "Qayerga kelish kerak? Ko'cha, uy, xonadon.",
        ),
        input: "text",
        saveAs: "address",
        next: "name",
      },
      name: { type: "ask", text: NAME, input: "text", saveAs: "name", next: "phone" },
      phone: { type: "ask", text: PHONE, input: "phone", saveAs: "phone", next: "save_request" },
      save_request: {
        type: "save",
        table: "requests",
        values: {
          problem: "{problem}",
          address: "{address}",
          name: "{name}",
          phone: "{phone}",
        },
        next: "notify",
      },
      notify: {
        type: "notify_owner",
        text: t(
          "Новая заявка: {problem}. {address}. {name}, {phone}",
          "Жаңа өтінім: {problem}. {address}. {name}, {phone}",
          "New request: {problem}. {address}. {name}, {phone}",
          "Yangi ariza: {problem}. {address}. {name}, {phone}",
        ),
        photo: "photo",
        next: "done",
      },
      done: {
        type: "end",
        text: t(
          "Заявка принята. Мастер позвонит вам на {phone}.",
          "Өтінім қабылданды. Шебер {phone} нөміріне қоңырау шалады.",
          "We have your request. The technician will call you on {phone}.",
          "Ariza qabul qilindi. Usta {phone} raqamiga qo'ng'iroq qiladi.",
        ),
      },
      human: HANDOFF,
    },
  }),

  survey: () => ({
    tables: {
      answers: {
        label: t("Ответы", "Жауаптар", "Answers", "Javoblar"),
        fields: {
          mark: { type: "text", label: t("Оценка", "Баға", "Rating", "Baho") },
          source: {
            type: "text",
            label: t("Откуда узнали", "Қайдан білді", "Source", "Qayerdan bildi"),
          },
          comment: { type: "text", label: t("Отзыв", "Пікір", "Comment", "Fikr") },
        },
      },
    },
    steps: {
      hello: {
        type: "message",
        text: t(
          "Спасибо, что были у нас! Ответите на три вопроса? Это меньше минуты.",
          "Бізде болғаныңызға рахмет! Үш сұраққа жауап бересіз бе? Бір минут та алмайды.",
          "Thank you for visiting! Will you answer three questions? It takes under a minute.",
          "Bizga kelganingiz uchun rahmat! Uchta savolga javob berasizmi? Bir daqiqadan kam.",
        ),
        buttons: [
          { text: t("Начать", "Бастау", "Start", "Boshlash"), go: "mark" },
          { text: HUMAN, go: "human" },
        ],
      },
      mark: {
        type: "ask",
        text: t("Как вам у нас?", "Бізде қалай болды?", "How was it?", "Bizda qanday bo'ldi?"),
        input: "choice",
        choices: [
          { value: "good", text: t("Понравилось", "Ұнады", "I liked it", "Yoqdi") },
          { value: "fine", text: t("Нормально", "Жақсы", "It was fine", "Yaxshi") },
          { value: "bad", text: t("Не понравилось", "Ұнамады", "I did not like it", "Yoqmadi") },
        ],
        saveAs: "mark",
        next: "source",
      },
      source: {
        type: "ask",
        text: t(
          "Откуда вы о нас узнали?",
          "Біз туралы қайдан білдіңіз?",
          "How did you hear about us?",
          "Biz haqimizda qayerdan bildingiz?",
        ),
        input: "choice",
        choices: [
          { value: "friends", text: t("От друзей", "Достардан", "From friends", "Do'stlardan") },
          { value: "instagram", text: t("Instagram", "Instagram", "Instagram", "Instagram") },
          { value: "map", text: t("Карты", "Карталар", "Maps", "Xaritalar") },
          { value: "other", text: t("Другое", "Басқа", "Other", "Boshqa") },
        ],
        saveAs: "source",
        next: "comment",
      },
      comment: {
        type: "ask",
        text: t(
          "Что нам улучшить? Напишите одним сообщением.",
          "Нені жақсартайық? Бір хабарламамен жазыңыз.",
          "What should we improve? Write it in one message.",
          "Nimani yaxshilaylik? Bitta xabarda yozing.",
        ),
        input: "text",
        saveAs: "comment",
        next: "save_answer",
      },
      save_answer: {
        type: "save",
        table: "answers",
        values: { mark: "{mark}", source: "{source}", comment: "{comment}" },
        next: "is_bad",
      },
      is_bad: {
        type: "branch",
        if: { var: "mark", op: "eq", value: "bad" },
        then: "notify",
        else: "done",
      },
      notify: {
        type: "notify_owner",
        text: t(
          "Гостю не понравилось: {comment}",
          "Қонаққа ұнамады: {comment}",
          "A guest was unhappy: {comment}",
          "Mehmonga yoqmadi: {comment}",
        ),
        next: "done",
      },
      done: {
        type: "end",
        text: t(
          "Спасибо! Мы всё прочитаем.",
          "Рахмет! Бәрін оқимыз.",
          "Thank you! We read every answer.",
          "Rahmat! Hammasini o'qiymiz.",
        ),
      },
      human: HANDOFF,
    },
  }),

  tickets: (o) => ({
    tables: {
      events: {
        label: t("События", "Іс-шаралар", "Events", "Tadbirlar"),
        fields: {
          name: { type: "text", label: L.title, required: true },
          when: { type: "text", label: t("Когда", "Қашан", "When", "Qachon") },
          price: {
            type: "money",
            label: t("Цена билета", "Билет бағасы", "Ticket price", "Chipta narxi"),
            required: true,
          },
        },
        rows: [
          {
            name: pick(
              o,
              t("‹Название события›", "‹Іс-шара атауы›", "‹Event name›", "‹Tadbir nomi›"),
            ),
            when: pick(
              o,
              t("‹дата и время›", "‹күні мен уақыты›", "‹date and time›", "‹sana va vaqt›"),
            ),
            price: 5000,
          },
        ],
      },
      guests: {
        label: t("Гости", "Қонақтар", "Guests", "Mehmonlar"),
        fields: {
          event: { type: "text", label: t("Событие", "Іс-шара", "Event", "Tadbir") },
          name: { type: "text", label: L.name },
          phone: { type: "phone", label: L.phone },
        },
      },
    },
    steps: {
      hello: {
        type: "message",
        text: t(
          "Здравствуйте! Здесь можно купить билет.",
          "Сәлеметсіз бе! Мұнда билет сатып алуға болады.",
          "Hello! You can buy a ticket here.",
          "Assalomu alaykum! Bu yerda chipta sotib olish mumkin.",
        ),
        buttons: [
          { text: t("Купить билет", "Билет алу", "Buy a ticket", "Chipta olish"), go: "event" },
          { text: t("Где проходит", "Қайда өтеді", "Where it is", "Qayerda o'tadi"), go: "place" },
          { text: HUMAN, go: "human" },
        ],
      },
      event: {
        type: "pick",
        text: t("Выберите событие", "Іс-шараны таңдаңыз", "Choose an event", "Tadbirni tanlang"),
        from: "events",
        label: "name",
        saveAs: "event",
        next: "about",
      },
      about: {
        type: "message",
        text: t(
          "{event.name}, {event.when}. Билет стоит {event.price} ₸.",
          "{event.name}, {event.when}. Билет бағасы {event.price} ₸.",
          "{event.name}, {event.when}. A ticket costs {event.price} ₸.",
          "{event.name}, {event.when}. Chipta narxi {event.price} ₸.",
        ),
        next: "name",
      },
      name: { type: "ask", text: NAME, input: "text", saveAs: "name", next: "phone" },
      phone: { type: "ask", text: PHONE, input: "phone", saveAs: "phone", next: "pay" },
      pay: {
        type: "block",
        block: "pay.transfer",
        params: {
          onPaid: "paid",
          product: "ticket",
          title: t("Билет", "Билет", "Ticket", "Chipta"),
          amount: "{event.price}",
          currency: "KZT",
          to: t(
            "Kaspi: ‹номер телефона, имя получателя›",
            "Kaspi: ‹телефон нөмірі, алушының аты›",
            "Kaspi: ‹phone number, recipient name›",
            "Kaspi: ‹telefon raqami, oluvchi ismi›",
          ),
        },
        onFail: "human",
      },
      paid: {
        type: "save",
        table: "guests",
        values: { event: "{event.name}", name: "{name}", phone: "{phone}" },
        next: "ticket",
      },
      ticket: {
        type: "block",
        block: "ticket.issue",
        params: { event: "{event.name}, {event.when}", holder: "{name}" },
        next: "see_you",
        onFail: "human",
      },
      see_you: {
        type: "end",
        text: t(
          "Ждём вас! Если планы изменятся, напишите нам.",
          "Сізді күтеміз! Жоспар өзгерсе, бізге жазыңыз.",
          "See you there! If your plans change, message us.",
          "Sizni kutamiz! Rejalar o'zgarsa, bizga yozing.",
        ),
      },
      place: {
        type: "message",
        text: t(
          "Адрес: ‹место и адрес›",
          "Мекенжай: ‹орны мен мекенжайы›",
          "Address: ‹venue and address›",
          "Manzil: ‹joy va manzil›",
        ),
        next: "hello",
      },
      human: HANDOFF,
    },
    payments: { onPaid: "paid", table: "payments" },
  }),
  shop: (o) => ({
    tables: {
      products: {
        label: t("Товары", "Тауарлар", "Products", "Mahsulotlar"),
        fields: {
          name: { type: "text", label: L.title, required: true },
          price: { type: "money", label: L.price, required: true },
          description: { type: "text", label: t("Описание", "Сипаттама", "Description", "Tavsif") },
          photo: { type: "text", label: t("Фото", "Фото", "Photo", "Rasm") },
        },
        rows: [
          {
            name: pick(o, t("‹Товар›", "‹Тауар›", "‹Product›", "‹Mahsulot›")),
            price: 5000,
            description: "",
            photo: "",
          },
        ],
      },
      orders: {
        label: t("Заказы", "Тапсырыстар", "Orders", "Buyurtmalar"),
        fields: {
          number: { type: "number", label: t("Номер", "Нөмірі", "Number", "Raqam") },
          name: { type: "text", label: L.name },
          phone: { type: "phone", label: L.phone },
        },
      },
    },
    steps: {
      hello: {
        type: "message",
        text: t(
          "Здравствуйте! Откройте витрину и выберите товары.",
          "Сәлеметсіз бе! Витринаны ашып, тауар таңдаңыз.",
          "Hello! Open the storefront and pick your items.",
          "Assalomu alaykum! Vitrinani oching va mahsulot tanlang.",
        ),
        buttons: [
          { text: t("Витрина", "Витрина", "Storefront", "Vitrina"), go: "shop" },
          { text: HUMAN, go: "human" },
        ],
      },
      shop: {
        type: "block",
        block: "shop.cart",
        params: { storefront: true },
        next: "name",
        onFail: "human",
      },
      name: { type: "ask", text: NAME, input: "text", saveAs: "name", next: "phone" },
      phone: { type: "ask", text: PHONE, input: "phone", saveAs: "phone", next: "pay" },
      pay: {
        type: "block",
        block: "pay.transfer",
        params: {
          onPaid: "paid",
          product: "order",
          title: t(
            "Заказ №{order.number}",
            "№{order.number} тапсырыс",
            "Order #{order.number}",
            "№{order.number} buyurtma",
          ),
          amount: "{order.total}",
          currency: "KZT",
          to: t(
            "Kaspi: ‹номер телефона, имя получателя›",
            "Kaspi: ‹телефон нөмірі, алушының аты›",
            "Kaspi: ‹phone number, recipient name›",
            "Kaspi: ‹telefon raqami, oluvchi ismi›",
          ),
        },
        onFail: "human",
      },
      paid: {
        type: "notify_owner",
        text: t(
          "Оплачен заказ №{order.number}: {order.items}. {name}, {phone}.",
          "№{order.number} тапсырыс төленді: {order.items}. {name}, {phone}.",
          "Order #{order.number} is paid: {order.items}. {name}, {phone}.",
          "№{order.number} buyurtma to'landi: {order.items}. {name}, {phone}.",
        ),
        next: "thanks",
      },
      thanks: {
        type: "end",
        text: t(
          "Спасибо! Заказ №{order.number} оплачен, мы свяжемся с вами.",
          "Рахмет! №{order.number} тапсырыс төленді, сізбен хабарласамыз.",
          "Thank you! Order #{order.number} is paid, we will contact you.",
          "Rahmat! №{order.number} buyurtma to'landi, siz bilan bog'lanamiz.",
        ),
      },
      human: HANDOFF,
    },
    payments: { onPaid: "paid", table: "payments" },
  }),

  /** Пустой лист: приветствие и связь с человеком, остальное владелец собирает на схеме сам. */
  blank: () => ({
    tables: {},
    steps: {
      hello: {
        type: "message",
        text: t(
          "Здравствуйте! ‹Что умеет ваш бот›",
          "Сәлеметсіз бе! ‹Ботыңыз не істей алады›",
          "Hello! ‹What your bot can do›",
          "Assalomu alaykum! ‹Botingiz nima qila oladi›",
        ),
        buttons: [{ text: HUMAN, go: "human" }],
      },
      human: HANDOFF,
    },
  }),

  hall: () => ({
    tables: {
      seats: {
        label: t("Места", "Орындар", "Seats", "Joylar"),
        fields: {
          seat: { type: "text", label: t("Место", "Орын", "Seat", "Joy"), required: true },
          row: { type: "text", label: t("Ряд", "Қатар", "Row", "Qator") },
          price: { type: "money", label: L.price, required: true },
        },
        rows: ["А1", "А2", "А3", "Б1", "Б2", "Б3"].map((seat) => ({
          seat,
          row: seat.slice(0, 1),
          price: seat.startsWith("А") ? 8000 : 5000,
        })),
      },
      guests: {
        label: t("Гости", "Қонақтар", "Guests", "Mehmonlar"),
        fields: {
          seats: { type: "text", label: t("Места", "Орындар", "Seats", "Joylar") },
          name: { type: "text", label: L.name },
          phone: { type: "phone", label: L.phone },
        },
      },
    },
    steps: {
      hello: {
        type: "message",
        text: t(
          "Здравствуйте! ‹Название концерта›, ‹дата и время›. Выберите места на схеме зала.",
          "Сәлеметсіз бе! ‹Концерт атауы›, ‹күні мен уақыты›. Зал сызбасынан орын таңдаңыз.",
          "Hello! ‹Concert name›, ‹date and time›. Choose your seats on the hall map.",
          "Assalomu alaykum! ‹Konsert nomi›, ‹sana va vaqt›. Zal sxemasidan joy tanlang.",
        ),
        buttons: [
          { text: t("Выбрать места", "Орын таңдау", "Choose seats", "Joy tanlash"), go: "name" },
          { text: HUMAN, go: "human" },
        ],
      },
      name: { type: "ask", text: NAME, input: "text", saveAs: "name", next: "phone" },
      phone: { type: "ask", text: PHONE, input: "phone", saveAs: "phone", next: "pick" },
      pick: {
        type: "block",
        block: "seats.pick",
        params: { price: "price", group: "row", event: "concert", max: 4, onExpire: "free" },
        next: "pay",
        onFail: "human",
      },
      pay: {
        type: "block",
        block: "pay.transfer",
        params: {
          onPaid: "paid",
          product: "seats",
          title: t(
            "Места {seats.list}",
            "Орындар {seats.list}",
            "Seats {seats.list}",
            "Joylar {seats.list}",
          ),
          amount: "{seats.total}",
          currency: "KZT",
          to: t(
            "Kaspi: ‹номер телефона, имя получателя›",
            "Kaspi: ‹телефон нөмірі, алушының аты›",
            "Kaspi: ‹phone number, recipient name›",
            "Kaspi: ‹telefon raqami, oluvchi ismi›",
          ),
        },
        onFail: "human",
      },
      paid: { type: "block", block: "seats.confirm", next: "save", onFail: "human" },
      save: {
        type: "save",
        table: "guests",
        values: { seats: "{seats.list}", name: "{name}", phone: "{phone}" },
        next: "ticket",
      },
      ticket: {
        type: "block",
        block: "ticket.issue",
        params: { event: "{seats.list}", holder: "{name}" },
        next: "see_you",
        onFail: "human",
      },
      see_you: {
        type: "end",
        text: t(
          "Ждём вас! Места {seats.list} ваши.",
          "Сізді күтеміз! {seats.list} орындары сіздікі.",
          "See you there! Seats {seats.list} are yours.",
          "Sizni kutamiz! {seats.list} joylari sizniki.",
        ),
      },
      free: { type: "block", block: "seats.release", next: "freed" },
      freed: { type: "end" },
      human: HANDOFF,
    },
    payments: { onPaid: "paid", table: "payments" },
  }),
};

const pick = (o: TemplateOptions, text: Four) => text[o.locale];

export function templateSpec(id: TemplateId, o: TemplateOptions): BotSpec {
  const languages = PAIR[o.locale];
  // Тексты написаны на четырёх языках: оставляем только языки этого бота.
  const localize = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(localize);
    if (typeof v !== "object" || v === null) return v;
    const r = v as Record<string, unknown>;
    if (typeof r.ru === "string" && typeof r.kk === "string")
      return Object.fromEntries(languages.map((l) => [l, r[l]]));
    return Object.fromEntries(Object.entries(r).map(([k, x]) => [k, localize(x)]));
  };
  return {
    specVersion: 1,
    bot: { name: o.name.slice(0, 64) || "Bot", languages, defaultLanguage: languages[0]! },
    start: "hello",
    commands: { start: "hello" },
    ...(localize(SPECS[id](o)) as object),
  } as unknown as BotSpec;
}
