import type { Lang } from "@/core/builder/spec";

/** Фразы движка для продавца. who — имя и номер клиента, sum — сумма с валютой. */
export interface OwnerTexts {
  handoff(who: string): string;
  clientWrote(who: string, text: string): string;
  clientSentFile(who: string): string;
  paid(sum: string, who: string, provider: string, id: string): string;
  paidMismatch(sum: string, who: string, provider: string, id: string): string;
  paidTwice(sum: string, who: string, provider: string, id: string): string;
  paymentLost(sum: string, who: string, id: string): string;
  invoiceFailed(id: string, who: string): string;
  inviteFailed(channel: string, who: string, payId: string): string;
  removeFailed(channel: string, who: string): string;
  accessEnded(channel: string, who: string): string;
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
}

export const OWNER: Record<Lang, OwnerTexts> = {
  ru: {
    handoff: (who) => `Клиент ${who} просит администратора`,
    clientWrote: (who, text) => `Сообщение от клиента ${who}: ${text}`,
    clientSentFile: (who) => `Клиент ${who} прислал файл`,
    paid: (sum, who, p, id) => `Оплата ${sum} от ${who} (${p}, №${id})`,
    paidMismatch: (sum, who, p, id) =>
      `Оплата ${sum} от ${who} (${p}, №${id}) не засчитана: не совпала со счётом`,
    paidTwice: (sum, who, p, id) =>
      `Оплата ${sum} от ${who} (${p}, №${id}) не засчитана: счёт уже оплачен, нужен возврат`,
    paymentLost: (sum, who, id) =>
      `Оплата ${sum} от ${who} (№${id}) поступила, но бот не смог её обработать. Проверьте и выдайте оплаченное вручную.`,
    invoiceFailed: (id, who) => `Не удалось отправить счёт №${id} клиенту ${who}`,
    inviteFailed: (ch, who, id) =>
      `Не удалось выдать ссылку в ${ch} клиенту ${who} за оплату №${id}. Бот админ канала?`,
    removeFailed: (ch, who) =>
      `Срок доступа клиента ${who} в ${ch} закончился, но убрать его не удалось. Бот админ канала?`,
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
    handoff: (who) => `${who} клиенті әкімшіні сұрап жатыр`,
    clientWrote: (who, text) => `${who} клиентінен хабарлама: ${text}`,
    clientSentFile: (who) => `${who} клиенті файл жіберді`,
    paid: (sum, who, p, id) => `Төлем ${sum}, клиент ${who} (${p}, №${id})`,
    paidMismatch: (sum, who, p, id) =>
      `Төлем ${sum}, клиент ${who} (${p}, №${id}) есептелмеді: шотпен сәйкес келмеді`,
    paidTwice: (sum, who, p, id) =>
      `Төлем ${sum}, клиент ${who} (${p}, №${id}) есептелмеді: шот бұрын төленген, қайтару керек`,
    paymentLost: (sum, who, id) =>
      `Төлем ${sum}, клиент ${who} (№${id}) түсті, бірақ бот оны өңдей алмады. Тексеріп, төленгенін қолмен беріңіз.`,
    invoiceFailed: (id, who) => `№${id} шотты ${who} клиентіне жіберу мүмкін болмады`,
    inviteFailed: (ch, who, id) =>
      `№${id} төлем үшін ${who} клиентіне ${ch} сілтемесін беру мүмкін болмады. Бот арна әкімшісі ме?`,
    removeFailed: (ch, who) =>
      `${who} клиентінің ${ch} қолжетімділігі аяқталды, бірақ оны шығару мүмкін болмады. Бот арна әкімшісі ме?`,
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
    handoff: (who) => `Mijoz ${who} administratorni so'rayapti`,
    clientWrote: (who, text) => `Mijoz ${who} yozdi: ${text}`,
    clientSentFile: (who) => `Mijoz ${who} fayl yubordi`,
    paid: (sum, who, p, id) => `To'lov ${sum}, mijoz ${who} (${p}, №${id})`,
    paidMismatch: (sum, who, p, id) =>
      `To'lov ${sum}, mijoz ${who} (${p}, №${id}) hisobga olinmadi: hisobga mos kelmadi`,
    paidTwice: (sum, who, p, id) =>
      `To'lov ${sum}, mijoz ${who} (${p}, №${id}) hisobga olinmadi: hisob oldin to'langan, qaytarish kerak`,
    paymentLost: (sum, who, id) =>
      `To'lov ${sum}, mijoz ${who} (№${id}) keldi, lekin bot uni qayta ishlay olmadi. Tekshirib, to'langanini qo'lda bering.`,
    invoiceFailed: (id, who) => `№${id} hisobni mijoz ${who}ga yuborib bo'lmadi`,
    inviteFailed: (ch, who, id) =>
      `№${id} to'lov uchun mijoz ${who}ga ${ch} havolasini berib bo'lmadi. Bot kanal administratorimi?`,
    removeFailed: (ch, who) =>
      `Mijoz ${who}ning ${ch} ga kirish muddati tugadi, lekin uni chiqarib bo'lmadi. Bot kanal administratorimi?`,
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
    handoff: (who) => `Customer ${who} asks for a person`,
    clientWrote: (who, text) => `Message from customer ${who}: ${text}`,
    clientSentFile: (who) => `Customer ${who} sent a file`,
    paid: (sum, who, p, id) => `Payment ${sum} from ${who} (${p}, No. ${id})`,
    paidMismatch: (sum, who, p, id) =>
      `Payment ${sum} from ${who} (${p}, No. ${id}) was not counted: it does not match the invoice`,
    paidTwice: (sum, who, p, id) =>
      `Payment ${sum} from ${who} (${p}, No. ${id}) was not counted: the invoice is already paid, a refund is needed`,
    paymentLost: (sum, who, id) =>
      `Payment ${sum} from ${who} (No. ${id}) arrived, but the bot could not process it. Please check it and deliver manually.`,
    invoiceFailed: (id, who) => `Could not send invoice No. ${id} to customer ${who}`,
    inviteFailed: (ch, who, id) =>
      `Could not give customer ${who} a link to ${ch} for payment No. ${id}. Is the bot a channel admin?`,
    removeFailed: (ch, who) =>
      `Access of customer ${who} to ${ch} has ended, but the customer could not be removed. Is the bot a channel admin?`,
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
    handoff: (who) => `${who} кардары администраторду сурап жатат`,
    clientWrote: (who, text) => `${who} кардарынан билдирүү: ${text}`,
    clientSentFile: (who) => `${who} кардары файл жөнөттү`,
    paid: (sum, who, p, id) => `Төлөм ${sum}, кардар ${who} (${p}, №${id})`,
    paidMismatch: (sum, who, p, id) =>
      `Төлөм ${sum}, кардар ${who} (${p}, №${id}) эсептелген жок: эсепке дал келген жок`,
    paidTwice: (sum, who, p, id) =>
      `Төлөм ${sum}, кардар ${who} (${p}, №${id}) эсептелген жок: эсеп мурда төлөнгөн, кайтаруу керек`,
    paymentLost: (sum, who, id) =>
      `Төлөм ${sum}, кардар ${who} (№${id}) келди, бирок бот аны иштете алган жок. Текшерип, төлөнгөндү кол менен бериңиз.`,
    invoiceFailed: (id, who) => `№${id} эсепти ${who} кардарына жөнөтүү мүмкүн болгон жок`,
    inviteFailed: (ch, who, id) =>
      `№${id} төлөм үчүн ${who} кардарына ${ch} шилтемесин берүү мүмкүн болгон жок. Бот каналдын админиби?`,
    removeFailed: (ch, who) =>
      `${who} кардарынын ${ch} мөөнөтү бүттү, бирок аны чыгаруу мүмкүн болгон жок. Бот каналдын админиби?`,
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
