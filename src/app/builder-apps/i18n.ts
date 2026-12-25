/** Приложения «Своего бота» внутри чата: схема мест и календарь записи для гостя. */
const ru = {
  bookTitle: "Запись",
  bookDay: "Выберите день",
  bookTime: "Выберите время",
  bookDone: "Записаться на {day} в {time}",
  bookEmpty: "Свободного времени нет. Вернитесь в чат с ботом.",
  weekdays: "Пн,Вт,Ср,Чт,Пт,Сб,Вс",
  title: "Выбор мест",
  free: "Свободно",
  taken: "Занято",
  chosen: "Выбрано: {n} из {max}",
  total: "Итого: {sum}",
  done: "Готово",
  count: "Сколько мест",
  outside: "Откройте эту страницу из бота в Telegram.",
  off: "Схема сейчас недоступна. Вернитесь в чат с ботом.",
  failed: "Не удалось загрузить схему. Проверьте связь и откройте её снова.",
  busy: "Слишком много обновлений подряд. Подождите минуту.",
  empty: "Свободных мест нет.",
} as const;
type Dict = Record<keyof typeof ru, string>;

const kk: Dict = {
  bookTitle: "Жазылу",
  bookDay: "Күнді таңдаңыз",
  bookTime: "Уақытты таңдаңыз",
  bookDone: "{day}, {time} жазылу",
  bookEmpty: "Бос уақыт жоқ. Ботпен чатқа оралыңыз.",
  weekdays: "Дс,Сс,Ср,Бс,Жм,Сн,Жс",
  title: "Орын таңдау",
  free: "Бос",
  taken: "Бос емес",
  chosen: "Таңдалды: {n} / {max}",
  total: "Барлығы: {sum}",
  done: "Дайын",
  count: "Неше орын",
  outside: "Бұл бетті Telegram-дағы боттан ашыңыз.",
  off: "Сызба қазір қолжетімсіз. Ботпен чатқа оралыңыз.",
  failed: "Сызбаны жүктеу мүмкін болмады. Байланысты тексеріп, қайта ашыңыз.",
  busy: "Тым көп жаңарту қатарынан. Бір минут күтіңіз.",
  empty: "Бос орын жоқ.",
};
const en: Dict = {
  bookTitle: "Booking",
  bookDay: "Choose a day",
  bookTime: "Choose a time",
  bookDone: "Book {day} at {time}",
  bookEmpty: "No free time. Go back to the chat with the bot.",
  weekdays: "Mo,Tu,We,Th,Fr,Sa,Su",
  title: "Choose seats",
  free: "Free",
  taken: "Taken",
  chosen: "Chosen: {n} of {max}",
  total: "Total: {sum}",
  done: "Done",
  count: "How many seats",
  outside: "Open this page from the bot in Telegram.",
  off: "The map is unavailable right now. Go back to the chat with the bot.",
  failed: "The map could not be loaded. Check the connection and open it again.",
  busy: "Too many refreshes in a row. Please wait a minute.",
  empty: "No free seats.",
};
const uz: Dict = {
  bookTitle: "Yozilish",
  bookDay: "Kunni tanlang",
  bookTime: "Vaqtni tanlang",
  bookDone: "{day}, {time} ga yozilish",
  bookEmpty: "Bo‘sh vaqt yo‘q. Bot bilan chatga qayting.",
  weekdays: "Du,Se,Ch,Pa,Ju,Sh,Ya",
  title: "Joy tanlash",
  free: "Bo‘sh",
  taken: "Band",
  chosen: "Tanlandi: {n} / {max}",
  total: "Jami: {sum}",
  done: "Tayyor",
  count: "Nechta joy",
  outside: "Bu sahifani Telegramdagi botdan oching.",
  off: "Sxema hozir mavjud emas. Bot bilan chatga qayting.",
  failed: "Sxemani yuklab bo‘lmadi. Aloqani tekshirib, qayta oching.",
  busy: "Ketma-ket juda ko‘p yangilash. Bir daqiqa kuting.",
  empty: "Bo‘sh joy yo‘q.",
};
const DICTS = { ru, kk, en, uz } as const;
export type AppsKey = keyof typeof ru;

export function appsT(lang: string | null | undefined) {
  const d: Dict = DICTS[(lang?.slice(0, 2) ?? "ru") as keyof typeof DICTS] ?? ru;
  return (key: AppsKey, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), d[key]);
}
