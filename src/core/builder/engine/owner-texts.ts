import type { Lang } from "@/core/builder/spec";

/** Фразы движка для продавца. who — имя и номер клиента, sum — сумма с валютой. */
export interface OwnerTexts {
  handoff(who: string): string;
  clientWrote(who: string, text: string): string;
  keeper(login: string): string;
  clientSentFile(who: string): string;
  paid(sum: string, who: string, provider: string, id: string): string;
  paidMismatch(sum: string, who: string, provider: string, id: string): string;
  paidTwice(sum: string, who: string, provider: string, id: string): string;
  paymentLost(sum: string, who: string, id: string): string;
  paidLate(sum: string, who: string, provider: string, id: string): string;
  paidByCode(who: string, title: string, code: string): string;
  restLeft(sum: string): string;
  restCame: string;
  restDone(id: string): string;
  invoiceFailed(id: string, who: string): string;
  inviteFailed(channel: string, who: string, payId: string): string;
  serviceFailed(host: string, who: string, why: string, data: string): string;
  serviceUnknown(host: string, who: string): string;
  aiUnsure(who: string, question: string): string;
  aiShort: string;
  aiClosed: string;
  removeFailed(channel: string, who: string): string;
  accessEnded(channel: string, who: string): string;
  joinFailed(channel: string, who: string, approve: boolean): string;
  memberUnknown(channel: string): string;
  groupCheckOff: string;
  transferReported(sum: string, who: string, title: string, id: string): string;
  moneyCame: string;
  moneyMissing: string;
  transferConfirmed(id: string): string;
  transferAlready(id: string): string;
  transferAsked(id: string): string;
  transferUnknown: string;
  tryAgain: string;
  /** Ответ на /scan: кнопка открывает сканер билетов в приложении бота. */
  scanIntro: string;
  /** Оплата пришла, а места за это время занял другой клиент. */
  seatsLost(seats: string, who: string): string;
  scanButton: string;
  bookingCancelled(what: string, who: string): string;
  bookingMoved(from: string, to: string, who: string): string;
  cancelDone: string;
  cancelAlready: string;
  cancelPast: string;
  cancelUnknown: string;
  /** Последняя строка записки о клиенте: как ему ответить. */
  replyHint: string;
  /** Проба черновика по проверочной ссылке. */
  testNote: string;
  testInvoice: (amount: string) => string;
  testPay: string;
  testInvite: string;
  testOver: string;
  toBot: string;
  returned: string;
  alreadyWithBot: string;
  replySent: string;
  replyNotSent: string;
  replyUnknown: string;
  replyText: string;
  replyWindow: string;
  windowClosed(who: string, text: string): string;
  noClient: string;
}

export const OWNER: Record<Lang, OwnerTexts> = {
  ru: {
    replyText:
      "В Instagram и WhatsApp отсюда уходит только текст. Файл отправьте из панели, в карточке клиента.",
    replyWindow:
      "Не отправлено: прошло больше 24 часов с последнего сообщения клиента, Instagram и WhatsApp больше не дают написать первым.",
    windowClosed: (who, text) =>
      `Сообщение для ${who} не ушло: клиент молчит больше 24 часов, Instagram и WhatsApp не дают написать первым. Свяжитесь сами. Текст:\n${text}`,
    paidLate: (sum, who, p, id) =>
      `Пришла оплата ${sum} от ${who} (${p}, ${id}), но заказ уже отменён. Выдайте заказ сами или верните деньги.`,
    paidByCode: (who, title, code) =>
      `Клиент ${who} оплатил «${title}» кодом ${code}, доплачивать нечего.`,
    restLeft: (sum) => `Это предоплата, остаток ${sum}. Когда получите его, нажмите кнопку.`,
    restCame: "Остаток получен",
    restDone: (id) => `Остаток по счёту №${id} записан, заказ оплачен полностью.`,
    bookingMoved: (from, to, who) => `Клиент ${who} перенёс запись: было ${from}, стало ${to}.`,
    bookingCancelled: (what, who) => `Клиент ${who} отменил запись ${what}. Время снова свободно.`,
    cancelDone: "Запись отменена, время свободно, клиент получил сообщение.",
    cancelAlready: "Эта запись уже отменена.",
    cancelPast: "Эта запись уже прошла.",
    cancelUnknown: "Такой записи нет.",
    replyHint: "Ответьте на это сообщение в Telegram, и клиент получит ваш ответ.",
    testNote: "Проба черновика, это не настоящий клиент.",
    testInvoice: (a) => `Счёт на ${a}. Это проба, деньги не списываются.`,
    testPay: "Оплатить понарошку",
    testInvite: "(здесь будет личная ссылка в канал)",
    testOver: "Эта проба уже закончена.",
    toBot: "Вернуть клиента боту",
    returned: "Клиент снова разговаривает с ботом.",
    alreadyWithBot: "С этим клиентом уже разговаривает бот.",
    replySent: "Клиент получил ваш ответ. Теперь он пишет вам, бот молчит.",
    replyNotSent: "Не отправлено: Telegram не принял сообщение. Возможно, клиент остановил бота.",
    replyUnknown:
      "Неизвестно, дошёл ли ответ: связь с Telegram прервалась. Повторно бот не отправлял.",
    noClient: "Такого клиента у бота нет.",
    handoff: (who) => `Клиент ${who} просит администратора`,
    clientWrote: (who, text) => `Сообщение от клиента ${who}: ${text}`,
    keeper: (x) => `Ведёт: ${x}`,
    clientSentFile: (who) => `Клиент ${who} прислал файл`,
    paid: (sum, who, p, id) => `Оплата ${sum} от ${who} (${p}, №${id})`,
    paidMismatch: (sum, who, p, id) =>
      `Оплата ${sum} от ${who} (${p}, №${id}) не засчитана: не совпала со счётом`,
    paidTwice: (sum, who, p, id) =>
      `Оплата ${sum} от ${who} (${p}, №${id}) не засчитана: счёт уже оплачен, нужен возврат`,
    paymentLost: (sum, who, id) =>
      `Оплата ${sum} от ${who} (№${id}) поступила, но бот не смог её обработать. Проверьте и выдайте оплаченное вручную.`,
    invoiceFailed: (id, who) => `Не удалось отправить счёт №${id} клиенту ${who}`,
    serviceFailed: (h, who, why, data) =>
      `Не удалось отправить данные в ${h} по клиенту ${who} (${why}). Внесите вручную:\n${data}`,
    aiUnsure: (who, q) => `ИИ не нашёл ответа в ваших сведениях. Вопрос от клиента ${who}:\n${q}`,
    aiShort:
      "На ИИ-балансе не хватает денег: бот не отвечает на вопросы сам и передаёт их вам. Пополните баланс в разделе «ИИ».",
    aiClosed:
      "ИИ в боте сейчас закрыт: он работает на подписке. Вопросы клиентов бот передаёт вам.",
    serviceUnknown: (h, who) =>
      `${h} не ответил по клиенту ${who}. Дошли ли данные, неизвестно: проверьте там.`,
    inviteFailed: (ch, who, id) =>
      `Не удалось выдать ссылку в ${ch} клиенту ${who} за оплату №${id}. Бот админ канала?`,
    removeFailed: (ch, who) =>
      `Срок доступа клиента ${who} в ${ch} закончился, но убрать его не удалось. Бот админ канала?`,
    joinFailed: (ch, who, yes) =>
      `Не удалось ${yes ? "принять" : "отклонить"} заявку клиента ${who} в ${ch}. Бот админ канала с правом приглашать?`,
    groupCheckOff:
      "Не могу проверять новичков в группе: нет права ограничивать участников. Сделайте бота админом группы.",
    memberUnknown: (ch) =>
      `Не вижу, кто подписан на ${ch}: клиенты уходят в запасной шаг. Сделайте бота админом канала.`,
    accessEnded: (ch, who) => `Доступ клиента ${who} в ${ch} закончился`,
    transferReported: (sum, who, title, id) =>
      `Клиент ${who} сообщает о переводе ${sum}: ${title}, счёт №${id}.\nПроверьте поступление в приложении банка и ответьте кнопкой.`,
    moneyCame: "Деньги пришли",
    moneyMissing: "Не пришли",
    transferConfirmed: (id) => `Счёт №${id} отмечен оплаченным, клиент получил ответ.`,
    transferAlready: (id) => `Счёт №${id} уже отмечен оплаченным.`,
    transferAsked: (id) => `По счёту №${id} попросили клиента проверить перевод и прислать чек.`,
    transferUnknown: "Такого счёта нет.",
    tryAgain: "Не получилось, нажмите ещё раз.",
    scanIntro: "Сканер билетов: наведите камеру на QR гостя. Каждый билет пропускается один раз.",
    scanButton: "Открыть сканер",
    seatsLost: (seats, who) =>
      `Клиент ${who} оплатил, но места ${seats} уже занял другой: бронь истекла до оплаты. Свяжитесь с клиентом.`,
  },
  kk: {
    replyText:
      "Instagram мен WhatsApp-қа бұл жерден тек мәтін кетеді. Файлды панельден, клиент карточкасынан жіберіңіз.",
    replyWindow:
      "Жіберілмеді: клиенттің соңғы хабарламасынан бері 24 сағаттан көп өтті, Instagram мен WhatsApp бірінші болып жазуға рұқсат бермейді.",
    windowClosed: (who, text) =>
      `${who} үшін хабарлама кетпеді: клиент 24 сағаттан бері үнсіз, Instagram мен WhatsApp бірінші болып жазуға рұқсат бермейді. Өзіңіз хабарласыңыз. Мәтіні:\n${text}`,
    paidLate: (sum, who, p, id) =>
      `${who} клиентінен ${sum} төлем түсті (${p}, ${id}), бірақ тапсырыс жойылған. Тапсырысты өзіңіз беріңіз немесе ақшаны қайтарыңыз.`,
    paidByCode: (who, title, code) =>
      `${who} клиенті «${title}» үшін ${code} кодымен төледі, қосымша төлем жоқ.`,
    restLeft: (sum) => `Бұл алдын ала төлем, қалғаны ${sum}. Оны алғанда батырманы басыңыз.`,
    restCame: "Қалғаны алынды",
    restDone: (id) => `№${id} шотының қалғаны жазылды, тапсырыс толық төленді.`,
    bookingMoved: (from, to, who) => `${who} клиенті жазылуды ауыстырды: ${from} орнына ${to}.`,
    bookingCancelled: (what, who) =>
      `${who} клиенті жазылудан бас тартты: ${what}. Уақыт қайтадан бос.`,
    cancelDone: "Жазылу тоқтатылды, уақыт бос, клиентке хабар жіберілді.",
    cancelAlready: "Бұл жазылу бұрын тоқтатылған.",
    cancelPast: "Бұл жазылудың уақыты өтіп кеткен.",
    cancelUnknown: "Мұндай жазылу жоқ.",
    replyHint: "Telegram-да осы хабарламаға жауап беріңіз, клиент жауабыңызды алады.",
    testNote: "Жобаны сынау, бұл нағыз клиент емес.",
    testInvoice: (a) => `${a} шоты. Бұл сынау, ақша алынбайды.`,
    testPay: "Сынап төлеу",
    testInvite: "(мұнда арнаға жеке сілтеме болады)",
    testOver: "Бұл сынау аяқталған.",
    toBot: "Клиентті ботқа қайтару",
    returned: "Клиент қайтадан ботпен сөйлесіп жатыр.",
    alreadyWithBot: "Бұл клиентпен бот сөйлесіп жатыр.",
    replySent: "Клиент жауабыңызды алды. Енді ол сізге жазады, бот үндемейді.",
    replyNotSent:
      "Жіберілмеді: Telegram хабарламаны қабылдамады. Клиент ботты тоқтатқан болуы мүмкін.",
    replyUnknown:
      "Жауаптың жеткені белгісіз: Telegram-мен байланыс үзілді. Бот қайта жіберген жоқ.",
    noClient: "Ботта мұндай клиент жоқ.",
    handoff: (who) => `${who} клиенті әкімшіні сұрап жатыр`,
    clientWrote: (who, text) => `${who} клиентінен хабарлама: ${text}`,
    keeper: (x) => `Жауапты: ${x}`,
    clientSentFile: (who) => `${who} клиенті файл жіберді`,
    paid: (sum, who, p, id) => `Төлем ${sum}, клиент ${who} (${p}, №${id})`,
    paidMismatch: (sum, who, p, id) =>
      `Төлем ${sum}, клиент ${who} (${p}, №${id}) есептелмеді: шотпен сәйкес келмеді`,
    paidTwice: (sum, who, p, id) =>
      `Төлем ${sum}, клиент ${who} (${p}, №${id}) есептелмеді: шот бұрын төленген, қайтару керек`,
    paymentLost: (sum, who, id) =>
      `Төлем ${sum}, клиент ${who} (№${id}) түсті, бірақ бот оны өңдей алмады. Тексеріп, төленгенін қолмен беріңіз.`,
    invoiceFailed: (id, who) => `№${id} шотты ${who} клиентіне жіберу мүмкін болмады`,
    serviceFailed: (h, who, why, data) =>
      `${who} клиенті бойынша деректерді ${h} сервисіне жіберу мүмкін болмады (${why}). Қолмен енгізіңіз:\n${data}`,
    aiUnsure: (who, q) => `ЖИ мәліметтеріңізден жауап таппады. ${who} клиентінің сұрағы:\n${q}`,
    aiShort:
      "ЖИ балансында ақша жетпейді: бот сұрақтарға өзі жауап бермей, сізге жібереді. Балансты «ЖИ» бөлімінде толтырыңыз.",
    aiClosed:
      "Боттағы ЖИ қазір жабық: ол жазылыммен жұмыс істейді. Клиент сұрақтарын бот сізге жібереді.",
    serviceUnknown: (h, who) =>
      `${h} сервисі ${who} клиенті бойынша жауап бермеді. Деректер жеткені белгісіз: сол жерден тексеріңіз.`,
    inviteFailed: (ch, who, id) =>
      `№${id} төлем үшін ${who} клиентіне ${ch} сілтемесін беру мүмкін болмады. Бот арна әкімшісі ме?`,
    removeFailed: (ch, who) =>
      `${who} клиентінің ${ch} қолжетімділігі аяқталды, бірақ оны шығару мүмкін болмады. Бот арна әкімшісі ме?`,
    joinFailed: (ch, who, yes) =>
      `${who} клиентінің ${ch} арнасына өтінімін ${yes ? "қабылдау" : "қабылдамау"} мүмкін болмады. Бот шақыру құқығы бар арна әкімшісі ме?`,
    groupCheckOff:
      "Топтағы жаңа адамдарды тексере алмаймын: қатысушыларды шектеу құқығы жоқ. Ботты топ әкімшісі етіңіз.",
    memberUnknown: (ch) =>
      `${ch} арнасына кім жазылғанын көре алмаймын: клиенттер қосалқы қадамға кетіп жатыр. Ботты арна әкімшісі етіңіз.`,
    accessEnded: (ch, who) => `${who} клиентінің ${ch} қолжетімділігі аяқталды`,
    transferReported: (sum, who, title, id) =>
      `${who} клиенті ${sum} аударғанын хабарлады: ${title}, шот №${id}.\nБанк қосымшасынан тексеріп, батырмамен жауап беріңіз.`,
    moneyCame: "Ақша түсті",
    moneyMissing: "Түскен жоқ",
    transferConfirmed: (id) => `№${id} шот төленген деп белгіленді, клиентке жауап жіберілді.`,
    transferAlready: (id) => `№${id} шот бұрын төленген деп белгіленген.`,
    transferAsked: (id) => `№${id} шот бойынша клиенттен аударымды тексеріп, чек жіберуді сұрадық.`,
    transferUnknown: "Мұндай шот жоқ.",
    tryAgain: "Болмады, қайта басыңыз.",
    scanIntro: "Билет сканері: камераны қонақтың QR-ына бағыттаңыз. Әр билет бір рет өткізіледі.",
    scanButton: "Сканерді ашу",
    seatsLost: (seats, who) =>
      `Клиент ${who} төледі, бірақ ${seats} орындарын басқа біреу алып қойды: бронь төлемге дейін бітті. Клиентпен байланысыңыз.`,
  },
  uz: {
    replyText:
      "Instagram va WhatsAppga bu yerdan faqat matn ketadi. Faylni paneldan, mijoz kartasidan yuboring.",
    replyWindow:
      "Yuborilmadi: mijozning oxirgi xabaridan 24 soatdan ko'p vaqt o'tdi, Instagram va WhatsApp birinchi bo'lib yozishga ruxsat bermaydi.",
    windowClosed: (who, text) =>
      `${who} uchun xabar ketmadi: mijoz 24 soatdan beri jim, Instagram va WhatsApp birinchi bo'lib yozishga ruxsat bermaydi. O'zingiz bog'laning. Matni:\n${text}`,
    paidLate: (sum, who, p, id) =>
      `${who} dan ${sum} to'lov keldi (${p}, ${id}), lekin buyurtma bekor qilingan. Buyurtmani o'zingiz bering yoki pulni qaytaring.`,
    paidByCode: (who, title, code) =>
      `${who} mijoz «${title}» uchun ${code} kodi bilan to'ladi, qo'shimcha to'lov yo'q.`,
    restLeft: (sum) => `Bu oldindan to'lov, qoldiq ${sum}. Uni olganingizda tugmani bosing.`,
    restCame: "Qoldiq olindi",
    restDone: (id) => `№${id} hisob qoldig'i yozildi, buyurtma to'liq to'landi.`,
    bookingMoved: (from, to, who) => `Mijoz ${who} yozuvni ko'chirdi: ${from} o'rniga ${to}.`,
    bookingCancelled: (what, who) => `Mijoz ${who} yozuvni bekor qildi: ${what}. Vaqt yana bo'sh.`,
    cancelDone: "Yozuv bekor qilindi, vaqt bo'sh, mijozga xabar yuborildi.",
    cancelAlready: "Bu yozuv allaqachon bekor qilingan.",
    cancelPast: "Bu yozuvning vaqti o'tib ketgan.",
    cancelUnknown: "Bunday yozuv yo'q.",
    replyHint: "Telegram'da shu xabarga javob yozing, mijoz javobingizni oladi.",
    testNote: "Qoralama sinovi, bu haqiqiy mijoz emas.",
    testInvoice: (a) => `${a} uchun hisob. Bu sinov, pul yechilmaydi.`,
    testPay: "Sinov uchun to'lash",
    testInvite: "(bu yerda kanalga shaxsiy havola bo'ladi)",
    testOver: "Bu sinov allaqachon tugagan.",
    toBot: "Mijozni botga qaytarish",
    returned: "Mijoz yana bot bilan gaplashmoqda.",
    alreadyWithBot: "Bu mijoz bilan bot gaplashmoqda.",
    replySent: "Mijoz javobingizni oldi. Endi u sizga yozadi, bot jim turadi.",
    replyNotSent: "Yuborilmadi: Telegram xabarni qabul qilmadi. Ehtimol, mijoz botni to'xtatgan.",
    replyUnknown: "Javob yetgani noma'lum: Telegram bilan aloqa uzildi. Bot qayta yubormadi.",
    noClient: "Botda bunday mijoz yo'q.",
    handoff: (who) => `Mijoz ${who} administratorni so'rayapti`,
    clientWrote: (who, text) => `Mijoz ${who} yozdi: ${text}`,
    keeper: (x) => `Masʼul: ${x}`,
    clientSentFile: (who) => `Mijoz ${who} fayl yubordi`,
    paid: (sum, who, p, id) => `To'lov ${sum}, mijoz ${who} (${p}, №${id})`,
    paidMismatch: (sum, who, p, id) =>
      `To'lov ${sum}, mijoz ${who} (${p}, №${id}) hisobga olinmadi: hisobga mos kelmadi`,
    paidTwice: (sum, who, p, id) =>
      `To'lov ${sum}, mijoz ${who} (${p}, №${id}) hisobga olinmadi: hisob oldin to'langan, qaytarish kerak`,
    paymentLost: (sum, who, id) =>
      `To'lov ${sum}, mijoz ${who} (№${id}) keldi, lekin bot uni qayta ishlay olmadi. Tekshirib, to'langanini qo'lda bering.`,
    invoiceFailed: (id, who) => `№${id} hisobni mijoz ${who}ga yuborib bo'lmadi`,
    serviceFailed: (h, who, why, data) =>
      `Mijoz ${who} bo'yicha ma'lumotni ${h} ga yuborib bo'lmadi (${why}). Qo'lda kiriting:\n${data}`,
    aiUnsure: (who, q) => `SI ma'lumotlaringizdan javob topmadi. Mijoz ${who} savoli:\n${q}`,
    aiShort:
      "SI balansida mablag' yetarli emas: bot savollarga o'zi javob bermay, sizga yuboradi. Balansni «SI» bo'limida to'ldiring.",
    aiClosed: "Botdagi SI hozir yopiq: u obunada ishlaydi. Mijoz savollarini bot sizga yuboradi.",
    serviceUnknown: (h, who) =>
      `${h} mijoz ${who} bo'yicha javob bermadi. Ma'lumot yetib borgani noma'lum: o'sha yerda tekshiring.`,
    inviteFailed: (ch, who, id) =>
      `№${id} to'lov uchun mijoz ${who}ga ${ch} havolasini berib bo'lmadi. Bot kanal administratorimi?`,
    removeFailed: (ch, who) =>
      `Mijoz ${who}ning ${ch} ga kirish muddati tugadi, lekin uni chiqarib bo'lmadi. Bot kanal administratorimi?`,
    joinFailed: (ch, who, yes) =>
      `Mijoz ${who}ning ${ch} ga arizasini ${yes ? "qabul qilib" : "rad etib"} bo'lmadi. Bot taklif qilish huquqiga ega kanal administratorimi?`,
    groupCheckOff:
      "Guruhdagi yangi a'zolarni tekshira olmayapman: a'zolarni cheklash huquqi yo'q. Botni guruh administratori qiling.",
    memberUnknown: (ch) =>
      `${ch} ga kim obuna bo'lganini ko'ra olmayapman: mijozlar zaxira qadamga o'tyapti. Botni kanal administratori qiling.`,
    accessEnded: (ch, who) => `Mijoz ${who}ning ${ch} ga kirish muddati tugadi`,
    transferReported: (sum, who, title, id) =>
      `Mijoz ${who} ${sum} o'tkazganini aytdi: ${title}, hisob №${id}.\nBank ilovasida tekshirib, tugma bilan javob bering.`,
    moneyCame: "Pul keldi",
    moneyMissing: "Kelmadi",
    transferConfirmed: (id) => `№${id} hisob to'langan deb belgilandi, mijozga javob yuborildi.`,
    transferAlready: (id) => `№${id} hisob allaqachon to'langan deb belgilangan.`,
    transferAsked: (id) =>
      `№${id} hisob bo'yicha mijozdan o'tkazmani tekshirib, chek yuborishni so'radik.`,
    transferUnknown: "Bunday hisob yo'q.",
    tryAgain: "Bo'lmadi, yana bosing.",
    scanIntro:
      "Chipta skaneri: kamerani mehmonning QR iga qarating. Har bir chipta bir marta o'tkaziladi.",
    scanButton: "Skanerni ochish",
    seatsLost: (seats, who) =>
      `Mijoz ${who} to'ladi, lekin ${seats} joylarni boshqa kishi band qildi: bron to'lovdan oldin tugadi. Mijoz bilan bog'laning.`,
  },
  en: {
    replyText:
      "Only text goes to Instagram and WhatsApp from here. Send the file from the panel, in the customer's card.",
    replyWindow:
      "Not sent: more than 24 hours have passed since the customer's last message, and Instagram and WhatsApp no longer let you write first.",
    windowClosed: (who, text) =>
      `The message for ${who} was not sent: the customer has been silent for over 24 hours, and Instagram and WhatsApp do not let you write first. Please contact them yourself. Text:\n${text}`,
    paidLate: (sum, who, p, id) =>
      `A payment of ${sum} came from ${who} (${p}, ${id}), but the order was already cancelled. Hand over the order yourself or refund the money.`,
    paidByCode: (who, title, code) =>
      `Client ${who} paid for “${title}” with code ${code}, nothing more to pay.`,
    restLeft: (sum) =>
      `This is a prepayment, ${sum} remains. Press the button once you receive it.`,
    restCame: "Rest received",
    restDone: (id) => `The rest of invoice No. ${id} is recorded, the order is fully paid.`,
    bookingMoved: (from, to, who) => `Customer ${who} moved the booking from ${from} to ${to}.`,
    bookingCancelled: (what, who) =>
      `Customer ${who} cancelled the booking ${what}. The time is free again.`,
    cancelDone: "The booking is cancelled, the time is free, and the customer got a message.",
    cancelAlready: "This booking is already cancelled.",
    cancelPast: "This booking is already in the past.",
    cancelUnknown: "There is no such booking.",
    replyHint: "Reply to this message in Telegram and the customer will get your answer.",
    testNote: "Draft trial, this is not a real customer.",
    testInvoice: (a) => `Invoice for ${a}. This is a trial, no money is charged.`,
    testPay: "Pretend to pay",
    testInvite: "(a personal channel link goes here)",
    testOver: "This trial is already over.",
    toBot: "Hand back to the bot",
    returned: "The customer is talking to the bot again.",
    alreadyWithBot: "The bot is already talking to this customer.",
    replySent: "The customer got your answer. They now write to you, and the bot stays quiet.",
    replyNotSent:
      "Not sent: Telegram did not accept the message. The customer may have stopped the bot.",
    replyUnknown:
      "It is unclear whether the answer arrived: the connection to Telegram broke. The bot did not send it again.",
    noClient: "The bot has no such customer.",
    handoff: (who) => `Customer ${who} asks for a person`,
    clientWrote: (who, text) => `Message from customer ${who}: ${text}`,
    keeper: (x) => `Assigned to: ${x}`,
    clientSentFile: (who) => `Customer ${who} sent a file`,
    paid: (sum, who, p, id) => `Payment ${sum} from ${who} (${p}, No. ${id})`,
    paidMismatch: (sum, who, p, id) =>
      `Payment ${sum} from ${who} (${p}, No. ${id}) was not counted: it does not match the invoice`,
    paidTwice: (sum, who, p, id) =>
      `Payment ${sum} from ${who} (${p}, No. ${id}) was not counted: the invoice is already paid, a refund is needed`,
    paymentLost: (sum, who, id) =>
      `Payment ${sum} from ${who} (No. ${id}) arrived, but the bot could not process it. Please check it and deliver manually.`,
    invoiceFailed: (id, who) => `Could not send invoice No. ${id} to customer ${who}`,
    serviceFailed: (h, who, why, data) =>
      `Could not send the data of customer ${who} to ${h} (${why}). Please enter it manually:\n${data}`,
    aiUnsure: (who, q) => `AI found no answer in your facts. Question from customer ${who}:\n${q}`,
    aiShort:
      "The AI balance is too low: the bot passes questions to you instead of answering. Top it up in the AI section.",
    aiClosed:
      "AI in the bot is closed now: it works on a subscription. The bot passes customer questions to you.",
    serviceUnknown: (h, who) =>
      `${h} did not reply about customer ${who}. It is unknown whether the data arrived: please check there.`,
    inviteFailed: (ch, who, id) =>
      `Could not give customer ${who} a link to ${ch} for payment No. ${id}. Is the bot a channel admin?`,
    removeFailed: (ch, who) =>
      `Access of customer ${who} to ${ch} has ended, but the customer could not be removed. Is the bot a channel admin?`,
    joinFailed: (ch, who, yes) =>
      `Could not ${yes ? "accept" : "decline"} the request of customer ${who} to join ${ch}. Is the bot a channel admin allowed to invite?`,
    groupCheckOff:
      "I can't check new group members: I have no right to restrict members. Make the bot a group admin.",
    memberUnknown: (ch) =>
      `I can't see who is subscribed to ${ch}, so customers go to the fallback step. Make the bot a channel admin.`,
    accessEnded: (ch, who) => `Access of customer ${who} to ${ch} has ended`,
    transferReported: (sum, who, title, id) =>
      `Customer ${who} reports a transfer of ${sum}: ${title}, invoice No. ${id}.\nCheck it in your bank app and answer with a button.`,
    moneyCame: "Money received",
    moneyMissing: "Not received",
    transferConfirmed: (id) =>
      `Invoice No. ${id} is marked as paid, the customer has been answered.`,
    transferAlready: (id) => `Invoice No. ${id} is already marked as paid.`,
    transferAsked: (id) =>
      `We asked the customer to check the transfer for invoice No. ${id} and send the receipt.`,
    transferUnknown: "There is no such invoice.",
    tryAgain: "That did not work, please tap again.",
    scanIntro: "Ticket scanner: point the camera at the guest's QR. Each ticket gets in once.",
    scanButton: "Open the scanner",
    seatsLost: (seats, who) =>
      `Customer ${who} paid, but seats ${seats} were taken by someone else: the hold expired before payment. Please contact the customer.`,
  },
  ky: {
    replyText:
      "Instagram менен WhatsApp'ка бул жерден текст гана кетет. Файлды панелден, кардардын карточкасынан жөнөтүңүз.",
    replyWindow:
      "Жөнөтүлгөн жок: кардардын акыркы билдирүүсүнөн бери 24 сааттан көп өттү, Instagram менен WhatsApp биринчи болуп жазууга уруксат бербейт.",
    windowClosed: (who, text) =>
      `${who} үчүн билдирүү кеткен жок: кардар 24 сааттан бери унчукпайт, Instagram менен WhatsApp биринчи болуп жазууга уруксат бербейт. Өзүңүз байланышыңыз. Тексти:\n${text}`,
    paidLate: (sum, who, p, id) =>
      `${who} кардарынан ${sum} төлөм келди (${p}, ${id}), бирок буйрутма жокко чыгарылган. Буйрутманы өзүңүз бериңиз же акчаны кайтарыңыз.`,
    paidByCode: (who, title, code) =>
      `${who} кардары «${title}» үчүн ${code} коду менен төлөдү, кошумча төлөм жок.`,
    restLeft: (sum) => `Бул алдын ала төлөм, калганы ${sum}. Аны алганда баскычты басыңыз.`,
    restCame: "Калганы алынды",
    restDone: (id) => `№${id} эсебинин калганы жазылды, буйрутма толук төлөндү.`,
    bookingMoved: (from, to, who) => `${who} кардары жазылууну жылдырды: ${from} ордуна ${to}.`,
    bookingCancelled: (what, who) =>
      `${who} кардары жазылууну жокко чыгарды: ${what}. Убакыт кайра бош.`,
    cancelDone: "Жазылуу жокко чыгарылды, убакыт бош, кардарга билдирүү жөнөтүлдү.",
    cancelAlready: "Бул жазылуу мурун эле жокко чыгарылган.",
    cancelPast: "Бул жазылуунун убактысы өтүп кеткен.",
    cancelUnknown: "Мындай жазылуу жок.",
    replyHint: "Telegram'да ушул билдирүүгө жооп жазыңыз, кардар жообуңузду алат.",
    testNote: "Долбоорду сынап көрүү, бул чыныгы кардар эмес.",
    testInvoice: (a) => `${a} эсеби. Бул сынак, акча алынбайт.`,
    testPay: "Сынап төлөө",
    testInvite: "(бул жерде каналга жеке шилтеме болот)",
    testOver: "Бул сынак бүткөн.",
    toBot: "Кардарды ботко кайтаруу",
    returned: "Кардар кайра бот менен сүйлөшүп жатат.",
    alreadyWithBot: "Бул кардар менен бот сүйлөшүп жатат.",
    replySent: "Кардар жообуңузду алды. Эми ал сизге жазат, бот унчукпайт.",
    replyNotSent:
      "Жөнөтүлгөн жок: Telegram билдирүүнү кабыл алган жок. Кардар ботту токтоткон болушу мүмкүн.",
    replyUnknown:
      "Жооптун жеткени белгисиз: Telegram менен байланыш үзүлдү. Бот кайра жөнөткөн жок.",
    noClient: "Ботто мындай кардар жок.",
    handoff: (who) => `${who} кардары администраторду сурап жатат`,
    clientWrote: (who, text) => `${who} кардарынан билдирүү: ${text}`,
    keeper: (x) => `Жооптуу: ${x}`,
    clientSentFile: (who) => `${who} кардары файл жөнөттү`,
    paid: (sum, who, p, id) => `Төлөм ${sum}, кардар ${who} (${p}, №${id})`,
    paidMismatch: (sum, who, p, id) =>
      `Төлөм ${sum}, кардар ${who} (${p}, №${id}) эсептелген жок: эсепке дал келген жок`,
    paidTwice: (sum, who, p, id) =>
      `Төлөм ${sum}, кардар ${who} (${p}, №${id}) эсептелген жок: эсеп мурда төлөнгөн, кайтаруу керек`,
    paymentLost: (sum, who, id) =>
      `Төлөм ${sum}, кардар ${who} (№${id}) келди, бирок бот аны иштете алган жок. Текшерип, төлөнгөндү кол менен бериңиз.`,
    invoiceFailed: (id, who) => `№${id} эсепти ${who} кардарына жөнөтүү мүмкүн болгон жок`,
    serviceFailed: (h, who, why, data) =>
      `${who} кардары боюнча маалыматты ${h} сервисине жөнөтүү мүмкүн болгон жок (${why}). Кол менен киргизиңиз:\n${data}`,
    aiUnsure: (who, q) => `ЖИ маалыматтарыңыздан жооп тапкан жок. ${who} кардарынын суроосу:\n${q}`,
    aiShort:
      "ЖИ балансында акча жетпейт: бот суроолорго өзү жооп бербей, сизге өткөрөт. Балансты «ЖИ» бөлүмүнөн толтуруңуз.",
    aiClosed:
      "Боттогу ЖИ азыр жабык: ал жазылууда иштейт. Кардарлардын суроолорун бот сизге өткөрөт.",
    serviceUnknown: (h, who) =>
      `${h} сервиси ${who} кардары боюнча жооп берген жок. Маалымат жеткени белгисиз: ошол жерден текшериңиз.`,
    inviteFailed: (ch, who, id) =>
      `№${id} төлөм үчүн ${who} кардарына ${ch} шилтемесин берүү мүмкүн болгон жок. Бот каналдын админиби?`,
    removeFailed: (ch, who) =>
      `${who} кардарынын ${ch} мөөнөтү бүттү, бирок аны чыгаруу мүмкүн болгон жок. Бот каналдын админиби?`,
    joinFailed: (ch, who, yes) =>
      `${who} кардарынын ${ch} каналына өтүнмөсүн ${yes ? "кабыл алуу" : "четке кагуу"} мүмкүн болгон жок. Бот чакыруу укугу бар каналдын админиби?`,
    groupCheckOff:
      "Топтогу жаңы адамдарды текшере албайм: катышуучуларды чектөө укугу жок. Ботту топтун админи кылыңыз.",
    memberUnknown: (ch) =>
      `${ch} каналына ким жазылганын көрө албайм: кардарлар кошумча кадамга кетип жатат. Ботту каналдын админи кылыңыз.`,
    accessEnded: (ch, who) => `${who} кардарынын ${ch} мөөнөтү бүттү`,
    transferReported: (sum, who, title, id) =>
      `${who} кардары ${sum} которгонун билдирди: ${title}, эсеп №${id}.\nБанк колдонмосунан текшерип, баскыч менен жооп бериңиз.`,
    moneyCame: "Акча түштү",
    moneyMissing: "Түшкөн жок",
    transferConfirmed: (id) => `№${id} эсеп төлөндү деп белгиленди, кардарга жооп жөнөтүлдү.`,
    transferAlready: (id) => `№${id} эсеп мурда төлөндү деп белгиленген.`,
    transferAsked: (id) =>
      `№${id} эсеп боюнча кардардан которууну текшерип, чек жөнөтүүнү сурадык.`,
    transferUnknown: "Мындай эсеп жок.",
    tryAgain: "Болгон жок, кайра басыңыз.",
    scanIntro:
      "Билет сканери: камераны коноктун QR'ына багыттаңыз. Ар бир билет бир жолу өткөрүлөт.",
    scanButton: "Сканерди ачуу",
    seatsLost: (seats, who) =>
      `Кардар ${who} төлөдү, бирок ${seats} орундарын башка бирөө ээлеп алды: брон төлөмгө чейин бүттү. Кардар менен байланышыңыз.`,
  },
};
