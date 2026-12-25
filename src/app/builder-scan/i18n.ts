/** Сканер билетов «Своего бота»: страница контролёра в приложении внутри чата. */
const ru = {
  title: "Сканер билетов",
  scan: "Сканировать билет",
  hint: "Наведите камеру на QR гостя. Каждый билет проходит один раз.",
  ok: "Проходите",
  used: "Билет уже использован",
  usedAt: "Прошёл в {time}",
  unknown: "Такого билета нет",
  off: "Сканер выключен: в боте нет билетов или он не запущен.",
  auth: "Откройте сканер из бота командой /scan.",
  expired: "Сканер открыт слишком давно. Закройте его и откройте снова командой /scan.",
  staff: "Сканер только для администраторов магазина.",
  busy: "Слишком много проверок подряд. Подождите минуту.",
  outside: "Откройте эту страницу из бота в Telegram: команда /scan.",
  failed: "Не удалось проверить билет, проверьте связь и отсканируйте ещё раз.",
} as const;
type Dict = Record<keyof typeof ru, string>;

const kk: Dict = {
  title: "Билет сканері",
  scan: "Билетті сканерлеу",
  hint: "Камераны қонақтың QR-ына бағыттаңыз. Әр билет бір рет өтеді.",
  ok: "Өтіңіз",
  used: "Билет қолданылған",
  usedAt: "{time} өтті",
  unknown: "Мұндай билет жоқ",
  off: "Сканер өшірулі: ботта билет жоқ немесе ол іске қосылмаған.",
  auth: "Сканерді боттан /scan командасымен ашыңыз.",
  expired: "Сканер тым ұзақ ашық тұр. Жауып, /scan командасымен қайта ашыңыз.",
  staff: "Сканер тек дүкен әкімшілеріне арналған.",
  busy: "Тым көп тексеру қатарынан. Бір минут күтіңіз.",
  outside: "Бұл бетті Telegram-дағы боттан ашыңыз: /scan командасы.",
  failed: "Билетті тексеру мүмкін болмады, байланысты тексеріп, қайта сканерлеңіз.",
};

const en: Dict = {
  title: "Ticket scanner",
  scan: "Scan a ticket",
  hint: "Point the camera at the guest's QR. Each ticket gets in once.",
  ok: "Come in",
  used: "Ticket already used",
  usedAt: "Entered at {time}",
  unknown: "No such ticket",
  off: "The scanner is off: the bot has no tickets or is not launched.",
  auth: "Open the scanner from the bot with the /scan command.",
  expired: "The scanner has been open too long. Close it and open it again with /scan.",
  staff: "The scanner is for shop administrators only.",
  busy: "Too many checks in a row. Please wait a minute.",
  outside: "Open this page from the bot in Telegram: the /scan command.",
  failed: "The ticket could not be checked. Check the connection and scan again.",
};

const uz: Dict = {
  title: "Chipta skaneri",
  scan: "Chiptani skanerlash",
  hint: "Kamerani mehmonning QR iga qarating. Har bir chipta bir marta o‘tadi.",
  ok: "Kiring",
  used: "Chipta allaqachon ishlatilgan",
  usedAt: "{time} da o‘tgan",
  unknown: "Bunday chipta yo‘q",
  off: "Skaner o‘chiq: botda chipta yo‘q yoki u ishga tushirilmagan.",
  auth: "Skanerni botdan /scan buyrug‘i bilan oching.",
  expired: "Skaner juda uzoq ochiq turibdi. Yoping va /scan bilan qayta oching.",
  staff: "Skaner faqat do‘kon administratorlari uchun.",
  busy: "Ketma-ket juda ko‘p tekshiruv. Bir daqiqa kuting.",
  outside: "Bu sahifani Telegramdagi botdan oching: /scan buyrug‘i.",
  failed: "Chiptani tekshirib bo‘lmadi, aloqani tekshirib, qayta skanerlang.",
};

const DICTS = { ru, kk, en, uz } as const;
export type ScanKey = keyof typeof ru;

/** Язык контролёра из Telegram; неизвестный — русский. */
export function scanT(lang: string | null | undefined) {
  const d: Dict = DICTS[(lang?.slice(0, 2) ?? "ru") as keyof typeof DICTS] ?? ru;
  return (key: ScanKey, vars: Record<string, string> = {}) =>
    Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), d[key]);
}
