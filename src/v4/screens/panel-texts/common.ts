import type { SellerLang } from "../screens";

/** Общие строки нескольких страниц панели v4: строки панели v4 на 4 языках. */
export const COMMON = {
  notConnected: {
    ru: "Новая версия платформы ещё не подключена к базе. Ваш магазин работает как раньше.",
    kk: "Платформаның жаңа нұсқасы әлі базаға қосылмаған. Дүкеніңіз бұрынғыдай жұмыс істейді.",
    en: "The new platform version isn't connected to the database yet. Your shop works as before.",
    uz: "Platformaning yangi versiyasi hali bazaga ulanmagan. Do'koningiz avvalgidek ishlaydi.",
  },
  noShop: {
    ru: "Ваш магазин ещё не перенесён в новую версию. Здесь появятся дела, когда перенос будет сделан.",
    kk: "Дүкеніңіз әлі жаңа нұсқаға көшірілмеген. Көшіру жасалғанда істер осында шығады.",
    en: "Your shop hasn't been moved to the new version yet. Cases will appear here once it is.",
    uz: "Do'koningiz hali yangi versiyaga ko'chirilmagan. Ko'chirilgach, ishlar shu yerda chiqadi.",
  },
  empty: {
    ru: "Дел нет — всё под контролем.",
    kk: "Істер жоқ — бәрі бақылауда.",
    en: "No cases — everything is under control.",
    uz: "Ishlar yo'q — hammasi nazoratda.",
  },
  paid: { ru: "оплачено", kk: "төленді", en: "paid", uz: "to'langan" },
  save: { ru: "Сохранить", kk: "Сақтау", en: "Save", uz: "Saqlash" },
  saved: { ru: "Сохранено.", kk: "Сақталды.", en: "Saved.", uz: "Saqlandi." },
  deskCatalog: { ru: "Каталог", kk: "Тауарлар", en: "Catalog", uz: "Katalog" },
  trackLabel: {
    ru: "Трек-номер или ссылка",
    kk: "Трек-нөмір немесе сілтеме",
    en: "Tracking number or link",
    uz: "Trek-raqam yoki havola",
  },
  deskStep: { ru: "Следующий шаг", kk: "Келесі қадам", en: "Next step", uz: "Keyingi qadam" },
  stepAccepted: { ru: "Принят", kk: "Қабылданды", en: "Accepted", uz: "Qabul qilindi" },
  stepWorking: { ru: "В работе", kk: "Жұмыста", en: "In progress", uz: "Ishlanmoqda" },
  stepReady: { ru: "Готов", kk: "Дайын", en: "Ready", uz: "Tayyor" },
  stepHanded: { ru: "Передан", kk: "Тапсырылды", en: "Handed over", uz: "Topshirildi" },
  stale: {
    ru: "Пока вы редактировали, настройки сохранил кто-то другой. Обновите страницу и внесите правку снова.",
    kk: "Сіз өңдеп жатқанда баптауларды басқа біреу сақтады. Бетті жаңартып, түзетуді қайта енгізіңіз.",
    en: "Someone else saved the settings while you were editing. Reload the page and make your change again.",
    uz: "Siz tahrirlayotganda sozlamalarni boshqa kishi saqladi. Sahifani yangilang va o'zgarishni qayta kiriting.",
  },
  promosLink: {
    ru: "Промокоды",
    kk: "Промокодтар",
    en: "Promo codes",
    uz: "Promokodlar",
  },
  courierUrl: {
    ru: "Ссылка на отслеживание (https://)",
    kk: "Бақылау сілтемесі (https://)",
    en: "Tracking link (https://)",
    uz: "Kuzatish havolasi (https://)",
  },
  courierPhone: {
    ru: "Телефон курьера",
    kk: "Курьердің телефоны",
    en: "Courier's phone",
    uz: "Kuryer telefoni",
  },
  courierService: { ru: "Служба", kk: "Қызмет", en: "Service", uz: "Xizmat" },
  courierSend: {
    ru: "Передать курьеру",
    kk: "Курьерге беру",
    en: "Hand to courier",
    uz: "Kuryerga topshirish",
  },
  courierSent: {
    ru: "Покупатель получил сообщение о курьере",
    kk: "Сатып алушы курьер туралы хабар алды",
    en: "The buyer got a message about the courier",
    uz: "Xaridor kuryer haqida xabar oldi",
  },
  courierAlready: {
    ru: "Это покупатель уже получил",
    kk: "Мұны сатып алушы алған",
    en: "The buyer already has this",
    uz: "Xaridor buni allaqachon olgan",
  },
  courierBad: {
    ru: "Ссылка — только https://, телефон — 5–20 цифр",
    kk: "Сілтеме тек https://, телефон 5–20 сан",
    en: "Link must be https://, phone 5–20 digits",
    uz: "Havola faqat https://, telefon 5–20 raqam",
  },
} satisfies Record<string, Record<SellerLang, string>>;
