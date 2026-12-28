import type { Locale } from "@/core/i18n/locale";
import { shiftIsoDay, type WeekDay } from "@/core/grade-subs/model";

/** Тексты бота «Подписки по классам» на четырёх языках (core/grade-subs). */
export type GradeCopy = {
  myGradesBtn: string;
  welcomeBar: (shop: string) => string;
  home: string;
  homeEmpty: string;
  soon: string;
  active: (until: string) => string;
  classNone: string;
  classUntil: (until: string) => string;
  classEnded: string;
  willOpen: string;
  grantWeek: (weeks: string) => string;
  grantMonth: (weeks: string) => string;
  grantQuarter: (weeks: string) => string;
  grantNothing: string;
  keepPaid: string;
  pickSubject: string;
  buyWeek: string;
  buyMonth: string;
  buyQuarter: string;
  freeSampleBtn: string;
  freeSampleTitle: (subject: string) => string;
  freeSampleEmpty: string;
  todayBtn: (dayLabel: string) => string;
  todayEmpty: string;
  currentWeekBtn: (no: number) => string;
  weekTitle: (cls: string, no: number, dates: string) => string;
  weekSubjectsHint: string;
  downloadAllWeek: string;
  weekAllEmpty: string;
  dayTitle: (subject: string, no: number, dates: string) => string;
  dayNames: readonly [string, string, string, string, string];
  dayGeneral: string;
  downloadAllSubject: string;
  weekFileDay: (subject: string, no: number, day: string) => string;
  filesShort: (n: number) => string;
  renew: string;
  buySub: string;
  back: string;
  toClasses: string;
  weekShort: (no: number) => string;
  weeks: (from: number, to: number) => string;
  weekLabel: (no: number, dates: string) => string;
  stHoliday: string;
  /** Отметка текущей недели в списке недель. */
  nowMark: string;
  /** Подпись к значкам над списком недель. */
  legend: string;
  subjectTitle: (cls: string, subject: string, quarter: string) => string;
  weekEmpty: string;
  weekLocked: string;
  weekLockedNoSub: string;
  weekPast: string;
  weekPastQuarter: string;
  weekSoon: (when: string) => string;
  weekFile: (subject: string, no: number) => string;
  prevQuarter: string;
  nextQuarter: string;
  noticeOpen: (cls: string, no: number) => string;
  openWeekBtn: (no: number) => string;
  noticeWarn2: (cls: string, until: string) => string;
  noticeWarn1: (cls: string) => string;
  noticeEnd: (cls: string, upTo: number) => string;
};

const ru: GradeCopy = {
  myGradesBtn: "📚 Мои классы",
  welcomeBar: (s) => `👋 Добро пожаловать в «${s}»!`,
  home: "Материалы по неделям. Выберите класс:",
  homeEmpty: "Скоро здесь появятся материалы. Загляните чуть позже.",
  soon: "скоро",
  active: (u) => `до ${u}`,
  classNone: "Подписки пока нет.",
  classUntil: (u) => `Подписка до ${u} включительно.`,
  classEnded: "Подписка закончилась. Оплаченные недели остаются у вас.",
  willOpen: "Что откроется сразу после оплаты:",
  grantWeek: (w) => `• Неделя: ${w}`,
  grantMonth: (w) => `• Месяц: ${w}`,
  grantQuarter: (w) => `• Четверть: ${w}`,
  grantNothing: "Материалы этого класса ещё не готовы.",
  keepPaid: "Оплаченное остаётся у вас и после конца срока.",
  pickSubject: "Выберите предмет:",
  buyWeek: "Купить неделю",
  buyMonth: "Купить месяц",
  buyQuarter: "Купить четверть",
  freeSampleBtn: "🎁 Бесплатный пример",
  freeSampleTitle: (s) => `🎁 ${s} · бесплатный пример`,
  freeSampleEmpty: "Бесплатных примеров для этого класса пока нет.",
  todayBtn: (d) => `📌 Материалы на сегодня (${d})`,
  todayEmpty: "На сегодня отдельных материалов нет — откройте текущую неделю целиком.",
  currentWeekBtn: (n) => `📅 Текущая неделя (№${n})`,
  weekTitle: (c, n, d) => `<b>${c} · Неделя ${n}</b>\n${d}`,
  weekSubjectsHint: "Выберите предмет или скачайте все материалы недели:",
  downloadAllWeek: "📥 Скачать все материалы недели",
  weekAllEmpty: "В этой неделе пока нет загруженных файлов.",
  dayTitle: (s, n, d) => `<b>${s} · Неделя ${n}</b>\n${d}\n\nВыберите день:`,
  dayNames: ["Пн", "Вт", "Ср", "Чт", "Пт"],
  dayGeneral: "Общие материалы недели",
  downloadAllSubject: "📥 Скачать всё за неделю",
  weekFileDay: (s, n, d) => `${s} · неделя ${n} · ${d}`,
  filesShort: (n) => `${n} ф.`,
  renew: "Продлить",
  buySub: "Купить подписку",
  back: "← Назад",
  toClasses: "← Классы",
  weekShort: (n) => `неделя ${n}`,
  weeks: (a, b) => (a === b ? `неделя ${a}` : `недели ${a}–${b}`),
  weekLabel: (n, d) => `Неделя ${n} · ${d}`,
  stHoliday: "каникулы",
  nowMark: "сейчас",
  legend: "✅ открыта · ⏳ скоро откроется · 🔒 не оплачена",
  subjectTitle: (c, s, q) => `<b>${c} · ${s}</b>\n${q}`,
  weekEmpty: "В этой неделе пока нет файлов по предмету.",
  weekLocked: "Эта неделя не входит в подписку. Продлите её, чтобы открыть.",
  weekLockedNoSub: "Эта неделя закрыта. Оформите подписку, чтобы открыть материалы.",
  weekPast: "Эта неделя уже прошла и в вашу подписку не входит.",
  weekPastQuarter: "Эта неделя уже прошла. Прошедшие недели открывает подписка на всю четверть.",
  weekSoon: (w) => `Неделя откроется ${w}.`,
  weekFile: (s, n) => `${s} · неделя ${n}`,
  prevQuarter: "◀ Прошлая четверть",
  nextQuarter: "Следующая четверть ▶",
  noticeOpen: (c, n) => `Неделя ${n} открыта: ${c}.`,
  openWeekBtn: (n) => `Открыть неделю ${n}`,
  noticeWarn2: (c, u) =>
    `Подписка «${c}» заканчивается ${u}. Продлите, чтобы новая неделя пришла вовремя.`,
  noticeWarn1: (c) =>
    `Сегодня последний день подписки «${c}». Продлите, чтобы не пропустить новую неделю.`,
  noticeEnd: (c, n) =>
    `Подписка «${c}» закончилась. Недели до ${n}-й остаются у вас, новые придут после продления.`,
};

const kk: GradeCopy = {
  myGradesBtn: "📚 Менің сыныптарым",
  welcomeBar: (s) => `👋 «${s}» ботына қош келдіңіз!`,
  home: "Апталық материалдар. Сыныпты таңдаңыз:",
  homeEmpty: "Материалдар жақында қосылады. Кейінірек кіріңіз.",
  soon: "жақында",
  active: (u) => `${u} дейін`,
  classNone: "Әзірге жазылым жоқ.",
  classUntil: (u) => `Жазылым ${u} қоса алғанда жарамды.`,
  classEnded: "Жазылым аяқталды. Төленген апталар сізде қалады.",
  willOpen: "Төлегеннен кейін бірден ашылады:",
  grantWeek: (w) => `• Апта: ${w}`,
  grantMonth: (w) => `• Ай: ${w}`,
  grantQuarter: (w) => `• Тоқсан: ${w}`,
  grantNothing: "Бұл сыныптың материалдары әлі дайын емес.",
  keepPaid: "Төленгені мерзім біткеннен кейін де сізде қалады.",
  pickSubject: "Пәнді таңдаңыз:",
  buyWeek: "Аптаны сатып алу",
  buyMonth: "Айды сатып алу",
  buyQuarter: "Тоқсанды сатып алу",
  freeSampleBtn: "🎁 Тегін үлгі",
  freeSampleTitle: (s) => `🎁 ${s} · тегін үлгі`,
  freeSampleEmpty: "Бұл сыныпқа тегін үлгілер әзірге қосылмаған.",
  todayBtn: (d) => `📌 Бүгінгі материалдар (${d})`,
  todayEmpty: "Бүгінге бөлек материал жоқ — ағымдағы аптаны толық ашыңыз.",
  currentWeekBtn: (n) => `📅 Ағымдағы апта (${n}-апта)`,
  weekTitle: (c, n, d) => `<b>${c} · ${n}-апта</b>\n${d}`,
  weekSubjectsHint: "Пәнді таңдаңыз немесе аптаның барлық материалын жүктеңіз:",
  downloadAllWeek: "📥 Аптаның барлық материалын жүктеу",
  weekAllEmpty: "Бұл аптада әзірге файлдар жүктелмеген.",
  dayTitle: (s, n, d) => `<b>${s} · ${n}-апта</b>\n${d}\n\nКүнді таңдаңыз:`,
  dayNames: ["Дс", "Сс", "Ср", "Бс", "Жм"],
  dayGeneral: "Аптаның жалпы материалдары",
  downloadAllSubject: "📥 Апта бойынша барлығын жүктеу",
  weekFileDay: (s, n, d) => `${s} · ${n}-апта · ${d}`,
  filesShort: (n) => `${n} ф.`,
  renew: "Ұзарту",
  buySub: "Жазылым сатып алу",
  back: "← Артқа",
  toClasses: "← Сыныптар",
  weekShort: (n) => `${n}-апта`,
  weeks: (a, b) => (a === b ? `${a}-апта` : `${a}–${b}-апталар`),
  weekLabel: (n, d) => `${n}-апта · ${d}`,
  stHoliday: "демалыс",
  nowMark: "қазір",
  legend: "✅ ашық · ⏳ жақында ашылады · 🔒 төленбеген",
  subjectTitle: (c, s, q) => `<b>${c} · ${s}</b>\n${q}`,
  weekEmpty: "Бұл аптада пән бойынша әзірге файл жоқ.",
  weekLocked: "Бұл апта жазылымға кірмейді. Ашу үшін жазылымды ұзартыңыз.",
  weekLockedNoSub: "Бұл апта жабық. Материалдарды ашу үшін жазылым сатып алыңыз.",
  weekPast: "Бұл апта өтіп кетті және жазылымыңызға кірмейді.",
  weekPastQuarter: "Бұл апта өтіп кетті. Өткен апталарды бүкіл тоқсанға жазылым ашады.",
  weekSoon: (w) => `Апта ${w} ашылады.`,
  weekFile: (s, n) => `${s} · ${n}-апта`,
  prevQuarter: "◀ Өткен тоқсан",
  nextQuarter: "Келесі тоқсан ▶",
  noticeOpen: (c, n) => `${n}-апта ашылды: ${c}.`,
  openWeekBtn: (n) => `${n}-аптаны ашу`,
  noticeWarn2: (c, u) =>
    `«${c}» жазылымы ${u} аяқталады. Жаңа апта уақытында келуі үшін ұзартыңыз.`,
  noticeWarn1: (c) =>
    `Бүгін «${c}» жазылымының соңғы күні. Жаңа аптаны өткізіп алмау үшін ұзартыңыз.`,
  noticeEnd: (c, n) =>
    `«${c}» жазылымы аяқталды. ${n}-аптаға дейінгі апталар сізде қалады, жаңалары ұзартқаннан кейін келеді.`,
};

const en: GradeCopy = {
  myGradesBtn: "📚 My grades",
  welcomeBar: (s) => `👋 Welcome to ${s}!`,
  home: "Weekly materials. Choose a grade:",
  homeEmpty: "Materials are coming soon. Please check back later.",
  soon: "soon",
  active: (u) => `until ${u}`,
  classNone: "No subscription yet.",
  classUntil: (u) => `Subscription runs through ${u}.`,
  classEnded: "Your subscription has ended. The weeks you paid for stay with you.",
  willOpen: "What opens right after payment:",
  grantWeek: (w) => `• Week: ${w}`,
  grantMonth: (w) => `• Month: ${w}`,
  grantQuarter: (w) => `• Term: ${w}`,
  grantNothing: "Materials for this grade are not ready yet.",
  keepPaid: "What you paid for stays with you after the subscription ends.",
  pickSubject: "Choose a subject:",
  buyWeek: "Buy a week",
  buyMonth: "Buy a month",
  buyQuarter: "Buy a term",
  freeSampleBtn: "🎁 Free sample",
  freeSampleTitle: (s) => `🎁 ${s} · free sample`,
  freeSampleEmpty: "No free samples for this grade yet.",
  todayBtn: (d) => `📌 Today's materials (${d})`,
  todayEmpty: "No materials tagged for today — open the full current week instead.",
  currentWeekBtn: (n) => `📅 Current week (#${n})`,
  weekTitle: (c, n, d) => `<b>${c} · Week ${n}</b>\n${d}`,
  weekSubjectsHint: "Choose a subject or download all materials for this week:",
  downloadAllWeek: "📥 Download all materials for this week",
  weekAllEmpty: "No files uploaded for this week yet.",
  dayTitle: (s, n, d) => `<b>${s} · Week ${n}</b>\n${d}\n\nChoose a day:`,
  dayNames: ["Mon", "Tue", "Wed", "Thu", "Fri"],
  dayGeneral: "General weekly materials",
  downloadAllSubject: "📥 Download all for the week",
  weekFileDay: (s, n, d) => `${s} · week ${n} · ${d}`,
  filesShort: (n) => `${n} f.`,
  renew: "Renew",
  buySub: "Buy subscription",
  back: "← Back",
  toClasses: "← Grades",
  weekShort: (n) => `week ${n}`,
  weeks: (a, b) => (a === b ? `week ${a}` : `weeks ${a}–${b}`),
  weekLabel: (n, d) => `Week ${n} · ${d}`,
  stHoliday: "holidays",
  nowMark: "now",
  legend: "✅ open · ⏳ opens soon · 🔒 not paid",
  subjectTitle: (c, s, q) => `<b>${c} · ${s}</b>\n${q}`,
  weekEmpty: "No files for this subject this week yet.",
  weekLocked: "This week is not in your subscription. Renew to open it.",
  weekLockedNoSub: "This week is locked. Subscribe to open the materials.",
  weekPast: "This week has passed and is not in your subscription.",
  weekPastQuarter: "This week has passed. Past weeks open with a subscription for the whole term.",
  weekSoon: (w) => `This week opens ${w}.`,
  weekFile: (s, n) => `${s} · week ${n}`,
  prevQuarter: "◀ Previous term",
  nextQuarter: "Next term ▶",
  noticeOpen: (c, n) => `Week ${n} is open: ${c}.`,
  openWeekBtn: (n) => `Open week ${n}`,
  noticeWarn2: (c, u) =>
    `Your “${c}” subscription ends ${u}. Renew so the next week arrives on time.`,
  noticeWarn1: (c) =>
    `Today is the last day of your “${c}” subscription. Renew so you don't miss the next week.`,
  noticeEnd: (c, n) =>
    `Your “${c}” subscription has ended. Weeks up to ${n} stay with you; new weeks arrive after you renew.`,
};

const uz: GradeCopy = {
  myGradesBtn: "📚 Mening sinflarim",
  welcomeBar: (s) => `👋 «${s}» botiga xush kelibsiz!`,
  home: "Haftalik materiallar. Sinfni tanlang:",
  homeEmpty: "Materiallar tez orada qo'shiladi. Keyinroq kiring.",
  soon: "tez orada",
  active: (u) => `${u} gacha`,
  classNone: "Hozircha obuna yo'q.",
  classUntil: (u) => `Obuna ${u} kuni ham amal qiladi.`,
  classEnded: "Obuna tugadi. To'langan haftalar sizda qoladi.",
  willOpen: "To'lovdan keyin darhol ochiladi:",
  grantWeek: (w) => `• Hafta: ${w}`,
  grantMonth: (w) => `• Oy: ${w}`,
  grantQuarter: (w) => `• Chorak: ${w}`,
  grantNothing: "Bu sinf materiallari hali tayyor emas.",
  keepPaid: "To'langanlari muddat tugagandan keyin ham sizda qoladi.",
  pickSubject: "Fanni tanlang:",
  buyWeek: "Haftani sotib olish",
  buyMonth: "Oyni sotib olish",
  buyQuarter: "Chorakni sotib olish",
  freeSampleBtn: "🎁 Bepul namuna",
  freeSampleTitle: (s) => `🎁 ${s} · bepul namuna`,
  freeSampleEmpty: "Bu sinf uchun hozircha bepul namunalar yo'q.",
  todayBtn: (d) => `📌 Bugungi materiallar (${d})`,
  todayEmpty: "Bugun uchun alohida materiallar yo'q — joriy haftani to'liq oching.",
  currentWeekBtn: (n) => `📅 Joriy hafta (${n}-hafta)`,
  weekTitle: (c, n, d) => `<b>${c} · ${n}-hafta</b>\n${d}`,
  weekSubjectsHint: "Fanni tanlang yoki haftaning barcha materiallarini yuklab oling:",
  downloadAllWeek: "📥 Haftaning barcha materiallarini yuklab olish",
  weekAllEmpty: "Bu haftada hali fayllar yuklanmagan.",
  dayTitle: (s, n, d) => `<b>${s} · ${n}-hafta</b>\n${d}\n\nKunni tanlang:`,
  dayNames: ["Du", "Se", "Ch", "Pa", "Ju"],
  dayGeneral: "Haftaning umumiy materiallari",
  downloadAllSubject: "📥 Hafta bo‘yicha hammasini yuklab olish",
  weekFileDay: (s, n, d) => `${s} · ${n}-hafta · ${d}`,
  filesShort: (n) => `${n} f.`,
  renew: "Uzaytirish",
  buySub: "Obuna sotib olish",
  back: "← Orqaga",
  toClasses: "← Sinflar",
  weekShort: (n) => `${n}-hafta`,
  weeks: (a, b) => (a === b ? `${a}-hafta` : `${a}–${b}-haftalar`),
  weekLabel: (n, d) => `${n}-hafta · ${d}`,
  stHoliday: "ta’til",
  nowMark: "hozir",
  legend: "✅ ochiq · ⏳ tez orada ochiladi · 🔒 to‘lanmagan",
  subjectTitle: (c, s, q) => `<b>${c} · ${s}</b>\n${q}`,
  weekEmpty: "Bu haftada fan bo'yicha hali fayl yo'q.",
  weekLocked: "Bu hafta obunaga kirmaydi. Ochish uchun obunani uzaytiring.",
  weekLockedNoSub: "Bu hafta yopiq. Materiallarni ochish uchun obuna rasmiylashtiring.",
  weekPast: "Bu hafta o‘tib ketdi va obunangizga kirmaydi.",
  weekPastQuarter: "Bu hafta o‘tib ketdi. O‘tgan haftalarni butun chorakka obuna ochadi.",
  weekSoon: (w) => `Hafta ${w} ochiladi.`,
  weekFile: (s, n) => `${s} · ${n}-hafta`,
  prevQuarter: "◀ O'tgan chorak",
  nextQuarter: "Keyingi chorak ▶",
  noticeOpen: (c, n) => `${n}-hafta ochildi: ${c}.`,
  openWeekBtn: (n) => `${n}-haftani ochish`,
  noticeWarn2: (c, u) =>
    `«${c}» obunasi ${u} tugaydi. Yangi hafta o'z vaqtida kelishi uchun uzaytiring.`,
  noticeWarn1: (c) =>
    `Bugun «${c}» obunasining oxirgi kuni. Yangi haftani o'tkazib yubormaslik uchun uzaytiring.`,
  noticeEnd: (c, n) =>
    `«${c}» obunasi tugadi. ${n}-haftagacha bo'lganlari sizda qoladi, yangilari uzaytirgandan keyin keladi.`,
};

export const GRADE_COPY: Record<Locale, GradeCopy> = { ru, kk, en, uz };

const INTL: Record<Locale, string> = { ru: "ru-RU", kk: "kk-KZ", en: "en-GB", uz: "uz-UZ" };

/** «8 февраля» в поясе магазина. */
export function dayMonth(t: number, locale: Locale, tz: string): string {
  return new Intl.DateTimeFormat(INTL[locale], {
    day: "numeric",
    month: "long",
    timeZone: tz,
  }).format(new Date(t));
}

/** «26–30 янв»: учебные дни недели (пн–пт) по первому дню. */
export function weekDates(day: string, locale: Locale): string {
  const start = new Date(`${day}T12:00:00Z`);
  const end = new Date(start.getTime() + 4 * 86_400_000);
  const f = (d: Date, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(INTL[locale], { ...o, timeZone: "UTC" }).format(d);
  const sameMonth = start.getUTCMonth() === end.getUTCMonth();
  return sameMonth
    ? `${f(start, { day: "numeric" })}–${f(end, { day: "numeric", month: "short" })}`
    : `${f(start, { day: "numeric", month: "short" })} – ${f(end, { day: "numeric", month: "short" })}`;
}

/** «Пн · 11 янв.»: день недели и его календарная дата внутри учебной недели. */
export function dayLabel(weekStartDay: string, day: WeekDay, locale: Locale): string {
  const iso = shiftIsoDay(weekStartDay, day - 1);
  const d = new Date(`${iso}T12:00:00Z`);
  const dateStr = new Intl.DateTimeFormat(INTL[locale], {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
  return `${GRADE_COPY[locale].dayNames[day - 1]} · ${dateStr}`;
}
