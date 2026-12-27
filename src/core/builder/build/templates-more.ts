import {
  HANDOFF,
  HUMAN,
  L,
  NAME,
  PHONE,
  pick,
  t,
  type Four,
  type TemplateOptions,
} from "./template-parts";

/** Готовые боты под дело: кафе, доставка, курсы, закрытый клуб, аренда, недвижимость. */

const same = (s: string): Four => ({ ru: s, kk: s, en: s, uz: s });
const ADDRESS = t("Адрес", "Мекенжай", "Address", "Manzil");
const CHOOSE = t("Выбрать", "Таңдау", "Choose", "Tanlash");
const ALL_RIGHT = t(
  "Проверьте, всё ли верно:",
  "Тексеріңіз, бәрі дұрыс па:",
  "Please check your answers:",
  "Tekshiring, hammasi to'g'rimi:",
);
const WHERE = {
  type: "message",
  text: t(
    "Мы находимся здесь: ‹ваш адрес›",
    "Біздің мекенжай: ‹мекенжайыңыз›",
    "You can find us here: ‹your address›",
    "Manzilimiz: ‹manzilingiz›",
  ),
  next: "hello",
};
const KASPI = t(
  "Kaspi: ‹номер телефона, имя получателя›",
  "Kaspi: ‹телефон нөмірі, алушының аты›",
  "Kaspi: ‹phone number, recipient name›",
  "Kaspi: ‹telefon raqami, oluvchi ismi›",
);
const CHANNEL = "‹@channel›";
const ask = (text: Four, input: string, saveAs: string, next: string, more: object = {}) => ({
  type: "ask",
  text,
  input,
  saveAs,
  next,
  ...more,
});
const end = (text: Four) => ({ type: "end", text });
const column = (type: string, label: Four, required?: true) => ({
  type,
  label,
  ...(required ? { required } : {}),
});

type Make = (o: TemplateOptions) => Record<string, unknown>;

const cafe: Make = (o) => ({
  tables: {
    dishes: {
      label: t("Меню", "Мәзір", "Menu", "Menyu"),
      fields: {
        name: column("text", L.title, true),
        price: column("money", L.price, true),
        about: column("text", t("Описание", "Сипаттама", "Description", "Tavsif")),
      },
      rows: [
        {
          name: pick(o, t("‹Блюдо›", "‹Тағам›", "‹Dish›", "‹Taom›")),
          price: 3000,
          about: pick(o, t("‹Что внутри›", "‹Құрамы›", "‹What is in it›", "‹Tarkibi›")),
        },
      ],
    },
    tables: {
      label: t("Брони столов", "Үстел брондары", "Table bookings", "Stol bronlari"),
      fields: {
        day: column("date", t("День", "Күні", "Day", "Kun")),
        time: column("text", t("Время", "Уақыты", "Time", "Vaqt")),
        guests: column("number", t("Гостей", "Қонақ саны", "Guests", "Mehmonlar")),
        name: column("text", L.name),
        phone: column("phone", L.phone),
      },
    },
  },
  steps: {
    hello: {
      type: "message",
      text: t(
        "Здравствуйте! Посмотрите меню или забронируйте стол.",
        "Сәлеметсіз бе! Мәзірді қараңыз немесе үстел брондаңыз.",
        "Hello! See the menu or book a table.",
        "Assalomu alaykum! Menyuni ko'ring yoki stol bron qiling.",
      ),
      buttons: [
        {
          text: t("Забронировать стол", "Үстел брондау", "Book a table", "Stol bron qilish"),
          go: "day",
        },
        { text: t("Меню", "Мәзір", "Menu", "Menyu"), go: "menu" },
        { text: ADDRESS, go: "address" },
        { text: HUMAN, go: "human" },
      ],
    },
    menu: {
      type: "cards",
      from: "dishes",
      saveAs: "dish",
      text: same("{dish.name}, {dish.price} ₸\n{dish.about}"),
      choose: t("Забронировать стол", "Үстел брондау", "Book a table", "Stol bron qilish"),
      next: "day",
      empty: "human",
    },
    day: ask(
      t("На какой день?", "Қай күнге?", "Which day?", "Qaysi kunga?"),
      "date",
      "day",
      "time",
      { calendar: true, check: { min: 0, max: 60 } },
    ),
    time: ask(
      t("Во сколько?", "Сағат нешеде?", "What time?", "Soat nechada?"),
      "time",
      "time",
      "guests",
      { check: { min: 11, max: 22 }, back: true },
    ),
    guests: ask(
      t(
        "Сколько будет гостей?",
        "Қанша қонақ болады?",
        "How many guests?",
        "Nechta mehmon bo'ladi?",
      ),
      "number",
      "guests",
      "name",
      { check: { min: 1, max: 50 }, back: true },
    ),
    name: ask(NAME, "text", "name", "phone", { known: true }),
    phone: ask(PHONE, "phone", "phone", "review", { known: true }),
    review: { type: "review", text: ALL_RIGHT, next: "save" },
    save: {
      type: "save",
      table: "tables",
      values: {
        day: "{day}",
        time: "{time}",
        guests: "{guests}",
        name: "{name}",
        phone: "{phone}",
      },
      next: "notify",
    },
    notify: {
      type: "notify_owner",
      text: t(
        "Бронь стола: {day} в {time}, гостей {guests}. {name}, {phone}",
        "Үстел броны: {day}, {time}, қонақ саны {guests}. {name}, {phone}",
        "Table booking: {day} at {time}, guests: {guests}. {name}, {phone}",
        "Stol broni: {day}, {time}, mehmonlar: {guests}. {name}, {phone}",
      ),
      next: "done",
    },
    done: end(
      t(
        "Заявка принята: {day} в {time}, гостей {guests}. Мы позвоним и подтвердим стол.",
        "Өтінім қабылданды: {day}, {time}, қонақ саны {guests}. Қоңырау шалып, үстелді растаймыз.",
        "Request received: {day} at {time}, guests: {guests}. We will call to confirm the table.",
        "Ariza qabul qilindi: {day}, {time}, mehmonlar: {guests}. Qo'ng'iroq qilib, stolni tasdiqlaymiz.",
      ),
    ),
    address: WHERE,
    human: HANDOFF,
  },
});

const delivery: Make = (o) => ({
  tables: {
    products: {
      label: t("Меню", "Мәзір", "Menu", "Menyu"),
      fields: {
        name: column("text", L.title, true),
        price: column("money", L.price, true),
        description: column("text", t("Описание", "Сипаттама", "Description", "Tavsif")),
        photo: column("text", t("Фото", "Фото", "Photo", "Rasm")),
      },
      rows: [
        {
          name: pick(o, t("‹Блюдо›", "‹Тағам›", "‹Dish›", "‹Taom›")),
          price: 3000,
          description: "",
          photo: "",
        },
      ],
    },
    orders: {
      label: t("Заказы", "Тапсырыстар", "Orders", "Buyurtmalar"),
      fields: { number: column("number", t("Номер", "Нөмірі", "Number", "Raqam")) },
    },
    trips: {
      label: t("Доставки", "Жеткізулер", "Deliveries", "Yetkazishlar"),
      fields: {
        number: column("number", t("Заказ", "Тапсырыс", "Order", "Buyurtma")),
        address: column("text", ADDRESS),
        pay: column("text", t("Оплата", "Төлем", "Payment", "To'lov")),
        phone: column("phone", L.phone),
      },
    },
  },
  steps: {
    hello: {
      type: "message",
      text: t(
        "Здравствуйте! Привезём еду к вам. Доставка: ‹цена и время›.",
        "Сәлеметсіз бе! Тамақты сізге жеткіземіз. Жеткізу: ‹бағасы мен уақыты›.",
        "Hello! We will bring food to you. Delivery: ‹price and time›.",
        "Assalomu alaykum! Taomni sizga yetkazamiz. Yetkazish: ‹narxi va vaqti›.",
      ),
      buttons: [
        { text: t("Заказать", "Тапсырыс беру", "Order", "Buyurtma berish"), go: "shop" },
        { text: HUMAN, go: "human" },
      ],
    },
    shop: {
      type: "block",
      block: "shop.cart",
      params: { storefront: true },
      next: "address",
      onFail: "human",
    },
    address: ask(
      t(
        "Куда привезти? Улица, дом, подъезд, квартира.",
        "Қайда жеткіземіз? Көше, үй, кіреберіс, пәтер.",
        "Where should we deliver? Street, building, entrance, flat.",
        "Qayerga yetkazamiz? Ko'cha, uy, kirish, xonadon.",
      ),
      "text",
      "address",
      "phone",
      { check: { min: 5 } },
    ),
    phone: ask(PHONE, "phone", "phone", "how", { known: true }),
    how: ask(
      t("Как оплатите?", "Қалай төлейсіз?", "How will you pay?", "Qanday to'laysiz?"),
      "choice",
      "how",
      "save",
      {
        choices: [
          {
            value: "transfer",
            text: t("Перевод сейчас", "Қазір аударым", "Transfer now", "Hozir o'tkazma"),
          },
          {
            value: "courier",
            text: t("Курьеру", "Курьерге", "To the courier", "Kuryerga"),
          },
        ],
      },
    ),
    save: {
      type: "save",
      table: "trips",
      values: {
        number: "{order.number}",
        address: "{address}",
        pay: "{how}",
        phone: "{phone}",
      },
      next: "is_transfer",
    },
    is_transfer: {
      type: "branch",
      if: { var: "how", op: "eq", value: "transfer" },
      then: "pay",
      else: "notify",
    },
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
        to: KASPI,
      },
      onFail: "human",
    },
    paid: {
      type: "message",
      text: t(
        "Оплата получена, спасибо!",
        "Төлем қабылданды, рахмет!",
        "Payment received, thank you!",
        "To'lov qabul qilindi, rahmat!",
      ),
      next: "notify",
    },
    notify: {
      type: "notify_owner",
      text: t(
        "Заказ №{order.number}: {order.items}. {address}. Оплата: {how}. {phone}",
        "№{order.number} тапсырыс: {order.items}. {address}. Төлем: {how}. {phone}",
        "Order #{order.number}: {order.items}. {address}. Payment: {how}. {phone}",
        "№{order.number} buyurtma: {order.items}. {address}. To'lov: {how}. {phone}",
      ),
      next: "done",
    },
    done: end(
      t(
        "Заказ №{order.number} принят. Привезём по адресу: {address}.",
        "№{order.number} тапсырыс қабылданды. Мына мекенжайға жеткіземіз: {address}.",
        "Order #{order.number} is accepted. We will deliver to: {address}.",
        "№{order.number} buyurtma qabul qilindi. Shu manzilga yetkazamiz: {address}.",
      ),
    ),
    human: HANDOFF,
  },
  payments: { onPaid: "paid", table: "payments" },
});

const courses: Make = (o) => ({
  tables: {
    courses: {
      label: t("Курсы", "Курстар", "Courses", "Kurslar"),
      fields: {
        name: column("text", L.title, true),
        price: column("money", L.price, true),
        about: column("text", t("Чему научит", "Не үйретеді", "What it teaches", "Nima o'rgatadi")),
        start: column("text", t("Начало", "Басталуы", "Starts", "Boshlanishi")),
      },
      rows: [
        {
          name: pick(o, t("‹Название курса›", "‹Курс атауы›", "‹Course name›", "‹Kurs nomi›")),
          price: 30000,
          about: pick(
            o,
            t("‹Чему научит›", "‹Не үйретеді›", "‹What it teaches›", "‹Nima o'rgatadi›"),
          ),
          start: pick(
            o,
            t("‹дата начала›", "‹басталу күні›", "‹start date›", "‹boshlanish sanasi›"),
          ),
        },
      ],
    },
    students: {
      label: t("Ученики", "Оқушылар", "Students", "O'quvchilar"),
      fields: {
        course: column("text", t("Курс", "Курс", "Course", "Kurs")),
        name: column("text", L.name),
        phone: column("phone", L.phone),
      },
    },
  },
  steps: {
    hello: {
      type: "message",
      text: t(
        "Здравствуйте! Выберите курс и запишитесь прямо здесь.",
        "Сәлеметсіз бе! Курсты таңдап, осы жерде жазылыңыз.",
        "Hello! Choose a course and sign up right here.",
        "Assalomu alaykum! Kursni tanlang va shu yerda yoziling.",
      ),
      buttons: [
        {
          text: t("Смотреть курсы", "Курстарды қарау", "See courses", "Kurslarni ko'rish"),
          go: "list",
        },
        { text: HUMAN, go: "human" },
      ],
    },
    list: {
      type: "cards",
      from: "courses",
      saveAs: "course",
      text: t(
        "{course.name}\n{course.about}\nНачало: {course.start}\n{course.price} ₸",
        "{course.name}\n{course.about}\nБасталуы: {course.start}\n{course.price} ₸",
        "{course.name}\n{course.about}\nStarts: {course.start}\n{course.price} ₸",
        "{course.name}\n{course.about}\nBoshlanishi: {course.start}\n{course.price} ₸",
      ),
      choose: t("Записаться", "Жазылу", "Sign up", "Yozilish"),
      next: "name",
      empty: "human",
    },
    name: ask(NAME, "text", "name", "phone", { known: true }),
    phone: ask(PHONE, "phone", "phone", "pay", { known: true }),
    pay: {
      type: "block",
      block: "pay.transfer",
      params: {
        onPaid: "save",
        product: "course",
        title: t("Курс", "Курс", "Course", "Kurs"),
        amount: "{course.price}",
        currency: "KZT",
        to: KASPI,
      },
      onFail: "human",
    },
    save: {
      type: "save",
      table: "students",
      values: { course: "{course.name}", name: "{name}", phone: "{phone}" },
      next: "welcome",
    },
    welcome: {
      type: "message",
      text: t(
        "Вы записаны на курс «{course.name}». Начало: {course.start}. Занятия здесь: ‹ссылка на занятия›",
        "Сіз «{course.name}» курсына жазылдыңыз. Басталуы: {course.start}. Сабақтар мұнда: ‹сабақтарға сілтеме›",
        "You are signed up for “{course.name}”. Starts: {course.start}. Lessons are here: ‹link to lessons›",
        "Siz «{course.name}» kursiga yozildingiz. Boshlanishi: {course.start}. Darslar shu yerda: ‹darslarga havola›",
      ),
      next: "later",
    },
    later: {
      type: "schedule",
      at: "now",
      offsetMinutes: 4320,
      run: "how_is_it",
      next: "bye",
    },
    how_is_it: end(
      t(
        "Как идут занятия? Если что-то непонятно, напишите нам.",
        "Сабақтар қалай өтуде? Түсініксіз нәрсе болса, бізге жазыңыз.",
        "How are the lessons going? If anything is unclear, message us.",
        "Darslar qanday ketyapti? Tushunarsiz narsa bo'lsa, bizga yozing.",
      ),
    ),
    bye: { type: "end" },
    human: HANDOFF,
  },
  payments: { onPaid: "save", table: "payments" },
});

const club: Make = () => ({
  tables: {},
  steps: {
    hello: {
      type: "message",
      text: t(
        "Здравствуйте! Это закрытый клуб ‹название›. Внутри: ‹что получают участники›.",
        "Сәлеметсіз бе! Бұл жабық клуб ‹атауы›. Ішінде: ‹қатысушылар не алады›.",
        "Hello! This is a private club, ‹name›. Inside: ‹what members get›.",
        "Assalomu alaykum! Bu yopiq klub ‹nomi›. Ichida: ‹a'zolar nima oladi›.",
      ),
      buttons: [
        {
          text: t("Вступить на месяц", "Бір айға кіру", "Join for a month", "Bir oyga qo'shilish"),
          go: "pay",
        },
        {
          text: t("Позвать друга", "Дос шақыру", "Invite a friend", "Do'stni taklif qilish"),
          go: "friend",
        },
        { text: HUMAN, go: "human" },
      ],
    },
    friend: { type: "block", block: "invite.link", next: "hello", onFail: "human" },
    pay: {
      type: "block",
      block: "pay.transfer",
      params: {
        onPaid: "access",
        product: "club",
        title: t("Клуб на месяц", "Клуб, бір ай", "Club for a month", "Klub, bir oy"),
        amount: 5000,
        currency: "KZT",
        to: KASPI,
      },
      onFail: "human",
    },
    access: {
      type: "block",
      block: "access.invite",
      params: { channel: CHANNEL, days: 30, onExpire: "close" },
      next: "remind",
      onFail: "human",
    },
    remind: {
      type: "schedule",
      at: "now",
      offsetMinutes: 38880,
      key: "club_ends",
      run: "soon",
      next: "bye",
    },
    soon: {
      type: "message",
      text: t(
        "Доступ в клуб заканчивается через три дня. Продлите сейчас, и дни сложатся.",
        "Клубқа қолжетімділік үш күннен кейін аяқталады. Қазір ұзартсаңыз, күндер қосылады.",
        "Your club access ends in three days. Renew now and the days add up.",
        "Klubga kirish uch kundan keyin tugaydi. Hozir uzaytirsangiz, kunlar qo'shiladi.",
      ),
      buttons: [{ text: t("Продлить", "Ұзарту", "Renew", "Uzaytirish"), go: "pay" }],
    },
    close: {
      type: "block",
      block: "access.revoke",
      params: { channel: CHANNEL },
      next: "closed",
      onFail: "bye",
    },
    closed: end(
      t(
        "Срок доступа закончился. Вернуться можно в любой день: отправьте /start",
        "Қолжетімділік мерзімі аяқталды. Кез келген күні оралуға болады: /start жіберіңіз",
        "Your access has ended. You can come back any day: send /start",
        "Kirish muddati tugadi. Istalgan kuni qaytish mumkin: /start yuboring",
      ),
    ),
    bye: { type: "end" },
    human: HANDOFF,
  },
  payments: { onPaid: "access", table: "payments" },
});

const rent: Make = (o) => ({
  tables: {
    items: {
      label: t("Что сдаёте", "Жалға не бересіз", "For rent", "Ijaraga"),
      fields: {
        name: column("text", L.title, true),
        price: column(
          "money",
          t("Цена за сутки", "Тәулігіне бағасы", "Price per day", "Bir kunlik narxi"),
          true,
        ),
        about: column("text", t("Описание", "Сипаттама", "Description", "Tavsif")),
      },
      rows: [
        {
          name: pick(
            o,
            t("‹Что сдаёте›", "‹Не жалға бересіз›", "‹Item for rent›", "‹Ijaraga nima berasiz›"),
          ),
          price: 10000,
          about: pick(
            o,
            t(
              "‹Описание и залог›",
              "‹Сипаттамасы мен кепілі›",
              "‹Description and deposit›",
              "‹Tavsif va garov›",
            ),
          ),
        },
      ],
    },
    rents: {
      label: t("Заявки на аренду", "Жалға алу өтінімдері", "Rent requests", "Ijara arizalari"),
      fields: {
        item: column("text", t("Что", "Не", "Item", "Nima")),
        from: column("date", t("С", "Басы", "From", "Dan")),
        to: column("date", t("По", "Соңы", "To", "Gacha")),
        name: column("text", L.name),
        phone: column("phone", L.phone),
      },
    },
  },
  steps: {
    hello: {
      type: "message",
      text: t(
        "Здравствуйте! Выберите, что взять в аренду, и на какие дни.",
        "Сәлеметсіз бе! Жалға не алатыныңызды және қай күндерге екенін таңдаңыз.",
        "Hello! Choose what to rent and for which days.",
        "Assalomu alaykum! Ijaraga nima olishni va qaysi kunlarga ekanini tanlang.",
      ),
      buttons: [
        { text: t("Выбрать", "Таңдау", "Choose", "Tanlash"), go: "list" },
        { text: t("Условия", "Шарттар", "Terms", "Shartlar"), go: "terms" },
        { text: HUMAN, go: "human" },
      ],
    },
    list: {
      type: "cards",
      from: "items",
      saveAs: "item",
      text: t(
        "{item.name}\n{item.about}\n{item.price} ₸ за сутки",
        "{item.name}\n{item.about}\nТәулігіне {item.price} ₸",
        "{item.name}\n{item.about}\n{item.price} ₸ per day",
        "{item.name}\n{item.about}\nKuniga {item.price} ₸",
      ),
      choose: CHOOSE,
      next: "days",
      empty: "human",
    },
    days: ask(
      t(
        "На какие дни? Отметьте первый и последний.",
        "Қай күндерге? Алғашқы және соңғы күнді белгілеңіз.",
        "Which days? Mark the first and the last one.",
        "Qaysi kunlarga? Birinchi va oxirgi kunni belgilang.",
      ),
      "period",
      "days",
      "name",
      { check: { min: 0 } },
    ),
    name: ask(NAME, "text", "name", "phone", { known: true }),
    phone: ask(PHONE, "phone", "phone", "save", { known: true }),
    save: {
      type: "save",
      table: "rents",
      values: {
        item: "{item.name}",
        from: "{days.from}",
        to: "{days.to}",
        name: "{name}",
        phone: "{phone}",
      },
      next: "notify",
    },
    notify: {
      type: "notify_owner",
      text: t(
        "Заявка на аренду: {item.name}, {days}. {name}, {phone}",
        "Жалға алу өтінімі: {item.name}, {days}. {name}, {phone}",
        "Rent request: {item.name}, {days}. {name}, {phone}",
        "Ijara arizasi: {item.name}, {days}. {name}, {phone}",
      ),
      next: "done",
    },
    done: end(
      t(
        "Заявка принята: {item.name}, {days}. Проверим, свободно ли, и напишем вам.",
        "Өтінім қабылданды: {item.name}, {days}. Бос па, тексеріп, сізге жазамыз.",
        "Request received: {item.name}, {days}. We will check if it is free and message you.",
        "Ariza qabul qilindi: {item.name}, {days}. Bo'shligini tekshirib, sizga yozamiz.",
      ),
    ),
    terms: {
      type: "message",
      text: t(
        "Условия: ‹залог, документы, где забрать›",
        "Шарттар: ‹кепіл, құжаттар, қайдан алу›",
        "Terms: ‹deposit, documents, pick-up place›",
        "Shartlar: ‹garov, hujjatlar, qayerdan olish›",
      ),
      next: "hello",
    },
    human: HANDOFF,
  },
});

const realty: Make = (o) => ({
  tables: {
    flats: {
      label: t("Объекты", "Нысандар", "Listings", "Obyektlar"),
      fields: {
        name: column("text", L.title, true),
        price: column("money", L.price, true),
        about: column("text", t("Описание", "Сипаттама", "Description", "Tavsif")),
      },
      rows: [
        {
          name: pick(
            o,
            t("‹Квартира, район›", "‹Пәтер, аудан›", "‹Flat, area›", "‹Kvartira, tuman›"),
          ),
          price: 30000000,
          about: pick(
            o,
            t(
              "‹Площадь, этаж, ремонт›",
              "‹Ауданы, қабаты, жөндеуі›",
              "‹Size, floor, condition›",
              "‹Maydoni, qavati, ta'miri›",
            ),
          ),
        },
      ],
    },
    leads: {
      label: t("Заявки", "Өтінімдер", "Requests", "Arizalar"),
      fields: {
        goal: column("text", t("Цель", "Мақсаты", "Goal", "Maqsad")),
        rooms: column("text", t("Комнат", "Бөлме", "Rooms", "Xona")),
        budget: column("text", t("Бюджет", "Бюджет", "Budget", "Byudjet")),
        flat: column("text", t("Объект", "Нысан", "Listing", "Obyekt")),
        name: column("text", L.name),
        phone: column("phone", L.phone),
      },
    },
  },
  steps: {
    hello: {
      type: "message",
      text: t(
        "Здравствуйте! Подберём жильё или покажем, что есть сейчас.",
        "Сәлеметсіз бе! Баспана таңдап береміз немесе қазір барын көрсетеміз.",
        "Hello! We will find you a home or show what is available now.",
        "Assalomu alaykum! Uy tanlab beramiz yoki hozir borini ko'rsatamiz.",
      ),
      buttons: [
        { text: t("Подобрать", "Таңдап беру", "Find me a home", "Tanlab berish"), go: "goal" },
        {
          text: t("Смотреть объекты", "Нысандарды қарау", "See listings", "Obyektlarni ko'rish"),
          go: "list",
        },
        { text: HUMAN, go: "human" },
      ],
    },
    list: {
      type: "cards",
      from: "flats",
      saveAs: "flat",
      text: same("{flat.name}\n{flat.about}\n{flat.price} ₸"),
      choose: t("Хочу посмотреть", "Көргім келеді", "Arrange a viewing", "Ko'rmoqchiman"),
      next: "name",
      empty: "goal",
    },
    goal: ask(
      t("Что вам нужно?", "Сізге не керек?", "What do you need?", "Sizga nima kerak?"),
      "choice",
      "goal",
      "rooms",
      {
        choices: [
          { value: "buy", text: t("Купить", "Сатып алу", "Buy", "Sotib olish") },
          { value: "rent", text: t("Снять", "Жалға алу", "Rent", "Ijaraga olish") },
          { value: "sell", text: t("Продать", "Сату", "Sell", "Sotish") },
        ],
      },
    ),
    rooms: ask(
      t(
        "Сколько комнат? Можно отметить несколько.",
        "Неше бөлме? Бірнешеуін белгілеуге болады.",
        "How many rooms? You can mark several.",
        "Nechta xona? Bir nechtasini belgilash mumkin.",
      ),
      "many",
      "rooms",
      "budget",
      {
        back: true,
        choices: [
          { value: "one", text: same("1") },
          { value: "two", text: same("2") },
          { value: "three", text: same("3") },
          { value: "four", text: same("4+") },
        ],
      },
    ),
    budget: ask(
      t(
        "Какой бюджет или цена? Напишите сумму.",
        "Бюджетіңіз не бағасы қандай? Соманы жазыңыз.",
        "What is your budget or price? Type the amount.",
        "Byudjet yoki narx qancha? Summani yozing.",
      ),
      "text",
      "budget",
      "name",
      { back: true, skip: true },
    ),
    name: ask(NAME, "text", "name", "phone", { known: true }),
    phone: ask(PHONE, "phone", "phone", "save", { known: true }),
    save: {
      type: "save",
      table: "leads",
      values: {
        goal: "{goal}",
        rooms: "{rooms}",
        budget: "{budget}",
        flat: "{flat.name}",
        name: "{name}",
        phone: "{phone}",
      },
      next: "notify",
    },
    notify: {
      type: "notify_owner",
      text: t(
        "Новая заявка. Нужно: {goal|посмотреть объект}. Комнат: {rooms|не указано}. Бюджет: {budget|не указан}. Объект: {flat.name|не выбран}. {name}, {phone}",
        "Жаңа өтінім. Керегі: {goal|нысанды көру}. Бөлме: {rooms|көрсетілмеген}. Бюджет: {budget|көрсетілмеген}. Нысан: {flat.name|таңдалмаған}. {name}, {phone}",
        "New request. Needs: {goal|a viewing}. Rooms: {rooms|not given}. Budget: {budget|not given}. Listing: {flat.name|not chosen}. {name}, {phone}",
        "Yangi ariza. Kerak: {goal|obyektni ko'rish}. Xona: {rooms|ko'rsatilmagan}. Byudjet: {budget|ko'rsatilmagan}. Obyekt: {flat.name|tanlanmagan}. {name}, {phone}",
      ),
      next: "done",
    },
    done: end(
      t(
        "Спасибо, {name}! Специалист позвонит вам на {phone}.",
        "Рахмет, {name}! Маман {phone} нөміріне қоңырау шалады.",
        "Thank you, {name}! An agent will call you on {phone}.",
        "Rahmat, {name}! Mutaxassis {phone} raqamiga qo'ng'iroq qiladi.",
      ),
    ),
    human: HANDOFF,
  },
});

/** Вечеринки и концерты: афиша, билет с QR, место на карте и розыгрыш среди подписчиков. */
const party: Make = (o) => ({
  tables: {
    events: {
      label: t("Афиша", "Афиша", "Events", "Afisha"),
      fields: {
        name: column("text", L.title, true),
        when: column("text", t("Когда", "Қашан", "When", "Qachon")),
        price: column(
          "money",
          t("Цена билета", "Билет бағасы", "Ticket price", "Chipta narxi"),
          true,
        ),
        photo: column("photo", t("Афиша, фото", "Афиша, фото", "Poster", "Afisha, rasm")),
      },
      rows: [
        {
          name: pick(o, t("‹Название вечеринки›", "‹Кеш атауы›", "‹Party name›", "‹Ziyofat nomi›")),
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
        event: column("text", t("Вечеринка", "Кеш", "Party", "Ziyofat")),
        name: column("text", L.name),
        phone: column("phone", L.phone),
      },
    },
    raffle: {
      label: t("Розыгрыш", "Ұтыс ойыны", "Prize draw", "Yutuqli o'yin"),
      fields: { name: column("text", L.name), phone: column("phone", L.phone) },
    },
  },
  tags: { raffle: pick(o, t("В розыгрыше", "Ұтыс ойынында", "In the draw", "O'yinda")) },
  steps: {
    hello: {
      type: "message",
      text: t(
        "Привет! Это ‹название›. Здесь афиша, билеты и розыгрыши.",
        "Сәлем! Бұл ‹атауы›. Мұнда афиша, билеттер және ұтыс ойындары.",
        "Hi! This is ‹name›. Find events, tickets and prize draws here.",
        "Salom! Bu ‹nomi›. Bu yerda afisha, chiptalar va yutuqli o'yinlar.",
      ),
      buttons: [
        {
          text: t("Ближайшая вечеринка", "Жақын кеш", "Next party", "Yaqin ziyofat"),
          go: "events",
          style: "primary",
        },
        { text: t("О проекте", "Жоба туралы", "About us", "Loyiha haqida"), go: "about" },
        {
          text: t("Где проходит", "Қайда өтеді", "Where it is", "Qayerda o'tadi"),
          go: "place",
          join: true,
        },
        { text: t("Розыгрыш", "Ұтыс ойыны", "Prize draw", "Yutuqli o'yin"), go: "in_already" },
        { text: t("Связаться", "Байланысу", "Contact us", "Bog'lanish"), go: "human", join: true },
      ],
    },
    events: {
      type: "cards",
      from: "events",
      photo: "photo",
      saveAs: "event",
      text: t(
        "**{event.name}**\n{event.when}\nБилет {event.price} ₸",
        "**{event.name}**\n{event.when}\nБилет {event.price} ₸",
        "**{event.name}**\n{event.when}\nTicket {event.price} ₸",
        "**{event.name}**\n{event.when}\nChipta {event.price} ₸",
      ),
      choose: t("Купить билет", "Билет алу", "Buy a ticket", "Chipta olish"),
      next: "name",
      empty: "soon",
    },
    soon: {
      type: "message",
      text: t(
        "Новую дату скоро объявим. Заглядывайте!",
        "Жаңа күнді жақында хабарлаймыз. Кіріп тұрыңыз!",
        "We will announce a new date soon. Check back!",
        "Yangi sanani tez orada e'lon qilamiz. Kirib turing!",
      ),
      next: "hello",
    },
    name: ask(NAME, "text", "name", "phone", { known: true }),
    phone: ask(PHONE, "phone", "phone", "pay", { known: true }),
    pay: {
      type: "block",
      block: "pay.transfer",
      params: {
        onPaid: "paid",
        product: "ticket",
        title: t(
          "Билет: {event.name}",
          "Билет: {event.name}",
          "Ticket: {event.name}",
          "Chipta: {event.name}",
        ),
        amount: "{event.price}",
        currency: "KZT",
        to: KASPI,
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
    see_you: end(
      t(
        "Ждём вас! Покажите QR на входе.",
        "Сізді күтеміз! Кіреберісте QR көрсетіңіз.",
        "See you there! Show the QR code at the door.",
        "Sizni kutamiz! Kirishda QR kodni ko'rsating.",
      ),
    ),
    about: {
      type: "message",
      text: t(
        "‹Расскажите о проекте: музыка, кто играет, чем отличаетесь›",
        "‹Жоба туралы айтыңыз: музыка, кім ойнайды, ерекшелігі›",
        "‹Tell about the project: music, who plays, what makes it special›",
        "‹Loyiha haqida ayting: musiqa, kim chaladi, farqi nimada›",
      ),
      buttons: [{ text: t("Назад", "Артқа", "Back", "Orqaga"), go: "hello" }],
    },
    place: WHERE,
    in_already: {
      type: "branch",
      if: { var: "tags", field: "raffle", op: "set" },
      then: "in_draw",
      else: "member",
    },
    member: {
      type: "block",
      block: "channel.member",
      params: {
        channel: CHANNEL,
        text: t(
          "В розыгрыше участвуют подписчики канала. Подпишитесь и нажмите проверку.",
          "Ұтыс ойынына арна жазылушылары қатысады. Жазылып, тексеруді басыңыз.",
          "The draw is for channel subscribers. Subscribe, then press check.",
          "O'yinda kanal obunachilari qatnashadi. Obuna bo'lib, tekshirishni bosing.",
        ),
      },
      next: "raffle_name",
      onFail: "human",
    },
    raffle_name: ask(NAME, "text", "name", "raffle_phone", { known: true }),
    raffle_phone: ask(PHONE, "phone", "phone", "join", { known: true }),
    join: {
      type: "save",
      table: "raffle",
      values: { name: "{name}", phone: "{phone}" },
      next: "mark",
    },
    mark: { type: "tag", add: ["raffle"], next: "in_draw" },
    in_draw: {
      type: "message",
      text: t(
        "Вы участвуете! Победителя выберем ‹когда› и напишем ему сюда.",
        "Сіз қатысасыз! Жеңімпазды ‹қашан› таңдап, осында жазамыз.",
        "You are in! We will pick the winner ‹when› and message them here.",
        "Siz qatnashyapsiz! G'olibni ‹qachon› tanlab, shu yerga yozamiz.",
      ),
      next: "hello",
    },
    human: HANDOFF,
  },
  payments: { onPaid: "paid", table: "payments" },
});

export const MORE = { party, cafe, delivery, courses, club, rent, realty };
