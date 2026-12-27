import type { SectionDict } from "../section";

/** «Счёт на Kaspi выставляю сам» (core/payments/kaspi-invoice) и НТИН товара (core/catalog/ntin). */
export const ru = {
  "settings.kaspiInvoice.title": "Счёт на Kaspi выставляю сам",
  "settings.kaspiInvoice.intro":
    "Для магазинов, которые сами выставляют счёт в Kaspi Pay, например чтобы в фискальном чеке был НТИН. Бот не показывает реквизиты и не просит чек: он спрашивает номер, на который выставить счёт, а вам присылает номер и список товаров с НТИН. Действует для заказов в тенге в боте, Instagram, WhatsApp и на сайте; другие способы оплаты в этом режиме покупателю не предлагаются. Добавлять Казахстан в «Способы оплаты» не нужно: без него бот сам принимает заказы из Казахстана в тенге.",
  "settings.kaspiInvoice.on": "Счёт на Kaspi выставляю сам",
  "settings.kaspiInvoice.bin": "Спрашивать БИН и название ИП или ТОО для счёт-фактуры",
  "settings.kaspiInvoice.binHint":
    "Необязательный вопрос после номера: частное лицо отвечает кнопкой «Я частное лицо».",
  "settings.kaspiInvoice.howPaid":
    "Когда счёт оплачен, нажмите «Счёт Kaspi оплачен» под уведомлением в Telegram или в карточке заказа: оплата запишется, заказ пойдёт в работу, покупатель получит сообщение. Неоплаченный заказ отмените кнопкой «Отклонить», остаток вернётся на склад. Такие заказы сами не отменяются и напоминаний с реквизитами не получают.",
  "product.ntin": "НТИН",
  "product.ntinHint":
    "Код товара из Национального каталога товаров (13 цифр) или штрихкод GTIN. Нужен для фискального чека и счёта Kaspi; виден вам в заказе и в выгрузке Excel.",
  "err.product.ntin": "НТИН — это 8–14 цифр, обычно 13.",
  "order.kaspiInvoice.title": "Счёт Kaspi",
  "order.kaspiInvoice.phone": "Номер для счёта",
  "order.kaspiInvoice.bin": "БИН / ИИН",
  "order.kaspiInvoice.company": "Покупатель",
  "order.kaspiInvoice.ntin": "НТИН",
  "order.kaspiInvoice.noNtin": "НТИН не указан",
  "order.kaspiInvoice.paid": "Счёт Kaspi оплачен",
  "order.kaspiInvoice.paidConfirm":
    "Отметить, что покупатель оплатил счёт Kaspi? Оплата запишется, заказ пойдёт в работу, покупатель получит сообщение.",
  "msg.orders.kaspiInvoicePaid": "Оплата по счёту Kaspi внесена: {sum}. Заказ #{no} в работе.",
  "msg.orders.kaspiInvoiceNothingDue": "По заказу #{no} вносить нечего: он уже оплачен или закрыт.",
};

export const kk: SectionDict<typeof ru> = {
  "settings.kaspiInvoice.title": "Kaspi шотын өзім жіберемін",
  "settings.kaspiInvoice.intro":
    "Kaspi Pay-де шотты өздері жіберетін дүкендерге арналған, мысалы фискалдық чекте НТИН болуы үшін. Бот деректемелерді көрсетпейді және чек сұрамайды: шотты қай нөмірге жіберу керегін сұрайды, ал сізге нөмір мен НТИН бар тауарлар тізімін жібереді. Ботта, Instagram, WhatsApp және сайтта теңгедегі тапсырыстарға қолданылады; бұл режимде басқа төлем тәсілдері ұсынылмайды. «Төлем тәсілдеріне» Қазақстанды қосу міндетті емес: онсыз бот Қазақстаннан теңгедегі тапсырыстарды өзі қабылдайды.",
  "settings.kaspiInvoice.on": "Kaspi шотын өзім жіберемін",
  "settings.kaspiInvoice.bin": "Шот-фактура үшін ЖК немесе ЖШС БСН мен атауын сұрау",
  "settings.kaspiInvoice.binHint":
    "Нөмірден кейінгі міндетті емес сұрақ: жеке тұлға «Жеке тұлғамын» түймесімен жауап береді.",
  "settings.kaspiInvoice.howPaid":
    "Шот төленгенде Telegram-дағы хабарламаның астындағы немесе тапсырыс картасындағы «Kaspi шоты төленді» түймесін басыңыз: төлем жазылады, тапсырыс жұмысқа өтеді, сатып алушыға хабар барады. Төленбеген тапсырысты «Қабылдамау» түймесімен болдырмаңыз, қалдық қоймаға оралады. Мұндай тапсырыстар өздігінен болдырылмайды және деректемелермен еске салу алмайды.",
  "product.ntin": "НТИН",
  "product.ntinHint":
    "Ұлттық тауарлар каталогындағы тауар коды (13 цифр) немесе GTIN штрихкоды. Фискалдық чек пен Kaspi шотына керек; тапсырыста және Excel жүктемесінде көрінеді.",
  "err.product.ntin": "НТИН — 8–14 цифр, әдетте 13.",
  "order.kaspiInvoice.title": "Kaspi шоты",
  "order.kaspiInvoice.phone": "Шотқа арналған нөмір",
  "order.kaspiInvoice.bin": "БСН / ЖСН",
  "order.kaspiInvoice.company": "Сатып алушы",
  "order.kaspiInvoice.ntin": "НТИН",
  "order.kaspiInvoice.noNtin": "НТИН көрсетілмеген",
  "order.kaspiInvoice.paid": "Kaspi шоты төленді",
  "order.kaspiInvoice.paidConfirm":
    "Сатып алушы Kaspi шотын төлегенін белгілейміз бе? Төлем жазылады, тапсырыс жұмысқа өтеді, сатып алушыға хабар барады.",
  "msg.orders.kaspiInvoicePaid":
    "Kaspi шоты бойынша төлем енгізілді: {sum}. #{no} тапсырыс жұмыста.",
  "msg.orders.kaspiInvoiceNothingDue":
    "#{no} тапсырыс бойынша енгізетін ештеңе жоқ: ол төленген немесе жабылған.",
};

export const en: SectionDict<typeof ru> = {
  "settings.kaspiInvoice.title": "I send the Kaspi invoice myself",
  "settings.kaspiInvoice.intro":
    'For shops that issue the invoice in Kaspi Pay themselves, for example to have the NTIN on the fiscal receipt. The bot shows no payment details and asks for no receipt: it asks which number to send the invoice to, and sends you the number and the item list with NTINs. Applies to orders in tenge in the bot, Instagram, WhatsApp and on the website; other payment methods are not offered in this mode. You don\'t need to add Kazakhstan to "Payment methods": without it the bot still takes orders from Kazakhstan in tenge.',
  "settings.kaspiInvoice.on": "I send the Kaspi invoice myself",
  "settings.kaspiInvoice.bin":
    "Ask for the sole proprietor's or company's BIN and name for a tax invoice",
  "settings.kaspiInvoice.binHint":
    'An optional question after the number: a private person answers with the "Private person" button.',
  "settings.kaspiInvoice.howPaid":
    'When the invoice is paid, tap "Kaspi invoice paid" under the Telegram notification or in the order card: the payment is recorded, the order goes into work and the buyer gets a message. Cancel an unpaid order with "Reject" and the stock comes back. These orders are never cancelled automatically and get no reminders with payment details.',
  "product.ntin": "NTIN",
  "product.ntinHint":
    "The product code from the National Product Catalogue (13 digits) or a GTIN barcode. Needed for the fiscal receipt and the Kaspi invoice; you see it in the order and in the Excel export.",
  "err.product.ntin": "An NTIN is 8–14 digits, usually 13.",
  "order.kaspiInvoice.title": "Kaspi invoice",
  "order.kaspiInvoice.phone": "Number for the invoice",
  "order.kaspiInvoice.bin": "BIN / IIN",
  "order.kaspiInvoice.company": "Buyer",
  "order.kaspiInvoice.ntin": "NTIN",
  "order.kaspiInvoice.noNtin": "no NTIN",
  "order.kaspiInvoice.paid": "Kaspi invoice paid",
  "order.kaspiInvoice.paidConfirm":
    "Mark the Kaspi invoice as paid by the buyer? The payment is recorded, the order goes into work and the buyer gets a message.",
  "msg.orders.kaspiInvoicePaid":
    "Kaspi invoice payment recorded: {sum}. Order #{no} is in progress.",
  "msg.orders.kaspiInvoiceNothingDue":
    "Nothing to record for order #{no}: it is already paid or closed.",
};

export const uz: SectionDict<typeof ru> = {
  "settings.kaspiInvoice.title": "Kaspi hisobini o'zim yuboraman",
  "settings.kaspiInvoice.intro":
    "Kaspi Pay'da hisobni o'zlari yuboradigan do'konlar uchun, masalan fiskal chekda NTIN bo'lishi uchun. Bot rekvizitlarni ko'rsatmaydi va chek so'ramaydi: hisobni qaysi raqamga yuborishni so'raydi, sizga esa raqam va NTIN bilan tovarlar ro'yxatini yuboradi. Botda, Instagram, WhatsApp va saytda tengedagi buyurtmalarga amal qiladi; bu rejimda boshqa to'lov usullari taklif qilinmaydi. «To'lov usullari»ga Qozog'istonni qo'shish shart emas: usiz ham bot Qozog'istondan tengedagi buyurtmalarni qabul qiladi.",
  "settings.kaspiInvoice.on": "Kaspi hisobini o'zim yuboraman",
  "settings.kaspiInvoice.bin": "Hisob-faktura uchun YaTT yoki MChJ BSN va nomini so'rash",
  "settings.kaspiInvoice.binHint":
    "Raqamdan keyingi ixtiyoriy savol: jismoniy shaxs «Jismoniy shaxsman» tugmasi bilan javob beradi.",
  "settings.kaspiInvoice.howPaid":
    "Hisob to'langach, Telegram'dagi xabar ostidagi yoki buyurtma kartasidagi «Kaspi hisobi to'landi» tugmasini bosing: to'lov yoziladi, buyurtma ishga o'tadi, xaridorga xabar boradi. To'lanmagan buyurtmani «Rad etish» bilan bekor qiling, qoldiq omborga qaytadi. Bunday buyurtmalar o'zi bekor qilinmaydi va rekvizitli eslatma olmaydi.",
  "product.ntin": "NTIN",
  "product.ntinHint":
    "Milliy tovarlar katalogidagi tovar kodi (13 ta raqam) yoki GTIN shtrixkodi. Fiskal chek va Kaspi hisobi uchun kerak; buyurtmada va Excel yuklamasida ko'rinadi.",
  "err.product.ntin": "NTIN — 8–14 ta raqam, odatda 13 ta.",
  "order.kaspiInvoice.title": "Kaspi hisobi",
  "order.kaspiInvoice.phone": "Hisob uchun raqam",
  "order.kaspiInvoice.bin": "BSN / JSHSHIR",
  "order.kaspiInvoice.company": "Xaridor",
  "order.kaspiInvoice.ntin": "NTIN",
  "order.kaspiInvoice.noNtin": "NTIN ko'rsatilmagan",
  "order.kaspiInvoice.paid": "Kaspi hisobi to'landi",
  "order.kaspiInvoice.paidConfirm":
    "Xaridor Kaspi hisobini to'laganini belgilaymizmi? To'lov yoziladi, buyurtma ishga o'tadi, xaridorga xabar boradi.",
  "msg.orders.kaspiInvoicePaid":
    "Kaspi hisobi bo'yicha to'lov kiritildi: {sum}. #{no} buyurtma ishda.",
  "msg.orders.kaspiInvoiceNothingDue":
    "#{no} buyurtma bo'yicha kiritadigan narsa yo'q: u to'langan yoki yopilgan.",
};
