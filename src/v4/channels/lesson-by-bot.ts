import { lessonFromMessage } from "@/core/courses/lesson-by-bot";
import type { V4Db } from "../core/db";
import {
  addBotLesson,
  botLessonCourses,
  coursesWithNumber,
  lessonsByBot,
  type BotLessonCourse,
} from "../core/lessons-by-bot";
import { listLessons } from "../core/platform";
import type { OutboundButton } from "./reply";

/**
 * Урок сообщением боту (172), как v3 lessons_by_bot: продавец в личке своего
 * бота присылает ссылку с подписью «1.2 Материалы» — урок в курс. Один курс —
 * сразу; несколько — бот спрашивает кнопками (`lbb:<курс>`), ссылку берёт из
 * текста своего вопроса (в нём сообщение продавца целиком). «👁 Посмотреть
 * урок» — `lbv:<урок>`. Видео файлом урок v4 не хранит: бот просит ссылку.
 * Выключено или не похоже на урок — null, дальше обычный чат продавца.
 */

type Lang = "ru" | "kk" | "en" | "uz";
type L = Record<Lang, string>;

export const LESSON_BY_BOT_TEXTS = {
  added: {
    ru: "✅ Новый урок {no} «{title}» в курсе «{course}».",
    kk: "✅ «{course}» курсында жаңа {no}-сабақ «{title}».",
    en: "✅ New lesson {no} “{title}” in “{course}”.",
    uz: "✅ «{course}» kursida yangi {no}-dars «{title}».",
  },
  appended: {
    ru: "✅ Ссылка добавлена в урок {no} «{title}» (курс «{course}»).",
    kk: "✅ Сілтеме {no}-сабаққа «{title}» қосылды («{course}» курсы).",
    en: "✅ Link added to lesson {no} “{title}” (course “{course}”).",
    uz: "✅ Havola {no}-darsga «{title}» qo'shildi («{course}» kursi).",
  },
  where: {
    ru: "Ученики увидят его в боте по кнопке «Уроки» и в личном кабинете — урок {no}.",
    kk: "Оқушылар оны боттағы «Сабақтар» батырмасы мен жеке кабинетте көреді — {no}-сабақ.",
    en: "Students will see it in the bot under “Lessons” and in their account — lesson {no}.",
    uz: "O'quvchilar uni botdagi «Darslar» tugmasida va shaxsiy kabinetda ko'radi — {no}-dars.",
  },
  tip: {
    ru: "Подсказка: в подписи пишите номер урока, например «1.1», — ссылка попадёт в этот урок. Подпись без номера — новый урок в конце курса.",
    kk: "Кеңес: жазуда сабақ нөмірін жазыңыз, мысалы «1.1», — сілтеме сол сабаққа түседі. Нөмірсіз жазу — курстың соңында жаңа сабақ.",
    en: "Tip: put the lesson number in the caption, e.g. “1.1”, and the link goes into that lesson. A caption without a number makes a new lesson at the end.",
    uz: "Maslahat: izohda dars raqamini yozing, masalan «1.1», — havola shu darsga tushadi. Raqamsiz izoh — kurs oxirida yangi dars.",
  },
  view: {
    ru: "👁 Посмотреть урок",
    kk: "👁 Сабақты көру",
    en: "👁 View lesson",
    uz: "👁 Darsni ko'rish",
  },
  open: {
    ru: "▶️ Открыть материал",
    kk: "▶️ Материалды ашу",
    en: "▶️ Open material",
    uz: "▶️ Materialni ochish",
  },
  gone: {
    ru: "Этого урока в курсе уже нет.",
    kk: "Бұл сабақ курста енді жоқ.",
    en: "This lesson is no longer in the course.",
    uz: "Bu dars kursda endi yo'q.",
  },
  again: {
    ru: "Эта ссылка уже есть в курсе — второй раз не добавляю.",
    kk: "Бұл сілтеме курста бар — екінші рет қоспаймын.",
    en: "This link is already in the course — not adding it twice.",
    uz: "Bu havola kursda bor — ikkinchi marta qo'shmayman.",
  },
  which: {
    ru: "В какой курс добавить урок?",
    kk: "Сабақты қай курсқа қосу керек?",
    en: "Which course should the lesson go to?",
    uz: "Darsni qaysi kursga qo'shay?",
  },
  none: {
    ru: "Курсов с уроками пока нет: добавьте курсу первый урок в панели, потом присылайте уроки сюда.",
    kk: "Сабақтары бар курс әзірге жоқ: панельде курсқа бірінші сабақты қосыңыз, содан кейін сабақтарды осында жіберіңіз.",
    en: "No courses with lessons yet: add a course's first lesson in the panel, then send lessons here.",
    uz: "Darslari bor kurs hozircha yo'q: panelda kursga birinchi darsni qo'shing, keyin darslarni shu yerga yuboring.",
  },
  full: {
    ru: "В курсе уже 100 уроков — больше добавить нельзя.",
    kk: "Курста 100 сабақ бар — бұдан артық қосуға болмайды.",
    en: "The course already has 100 lessons — no more can be added.",
    uz: "Kursda allaqachon 100 ta dars bor — boshqa qo'shib bo'lmaydi.",
  },
  videosFull: {
    ru: "В уроке уже 10 ссылок или длинный текст — больше добавить нельзя.",
    kk: "Сабақта 10 сілтеме немесе ұзын мәтін бар — бұдан артық қосуға болмайды.",
    en: "The lesson already has 10 links or a long text — no more can be added.",
    uz: "Darsda allaqachon 10 ta havola yoki uzun matn bor — boshqa qo'shib bo'lmaydi.",
  },
  badLink: {
    ru: "Ссылка не подходит: нужна https-ссылка до 500 знаков.",
    kk: "Сілтеме жарамайды: 500 таңбаға дейінгі https-сілтеме керек.",
    en: "This link won't work: it must be an https link up to 500 characters.",
    uz: "Havola mos emas: 500 belgigacha https-havola kerak.",
  },
  videoFile: {
    ru: "Видео файлом урок пока не принимает. Загрузите видео туда, где оно хранится (YouTube, Google Диск и т. п.), и пришлите сюда ссылку с подписью, например «1.2 Материалы».",
    kk: "Сабақ әзірге бейнені файлмен қабылдамайды. Бейнені сақтау орнына жүктеңіз (YouTube, Google Drive және т.б.) және осында «1.2 Материалдар» сияқты жазуы бар сілтемені жіберіңіз.",
    en: "Lessons don't take video files yet. Upload the video where you keep it (YouTube, Google Drive, etc.) and send the link here with a caption such as “1.2 Materials”.",
    uz: "Dars hozircha videoni fayl sifatida qabul qilmaydi. Videoni saqlanadigan joyga yuklang (YouTube, Google Drive va h.k.) va bu yerga «1.2 Materiallar» kabi izohli havolani yuboring.",
  },
  fallback: { ru: "Урок {no}", kk: "{no}-сабақ", en: "Lesson {no}", uz: "{no}-dars" },
} satisfies Record<string, L>;

const T = LESSON_BY_BOT_TEXTS;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Курсов в вопросе «в какой» — не больше (кнопок у сообщения Telegram немного). */
const COURSE_BUTTONS_MAX = 20;

function langOf(lang: string): Lang {
  return lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";
}

function fill(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export type SellerLessonReply = { text: string; buttons: OutboundButton[] };

export type SellerLessonInput =
  | {
      kind: "message";
      text: string | null;
      /** Личный чат продавца с ботом (не группа уведомлений). */
      private: boolean;
      /** Ответ на сообщение (свайп «Ответить») — это ответ покупателю, не урок. */
      replied: boolean;
      /** Видео файлом (или документ-видео). */
      video: boolean;
    }
  | { kind: "tap"; data: string; question: string | null };

/** Похоже ли это на урок из бота — без чтения базы (чтобы обычный чат продавца не платил). */
export function maybeSellerLesson(input: SellerLessonInput): boolean {
  if (input.kind === "tap") return /^lb[bv]:/.test(input.data);
  if (!input.private || input.replied) return false;
  return input.video || lessonFromMessage(input.text ?? undefined) !== null;
}

export async function sellerLessonTurn(
  db: V4Db,
  a: { botId: string; lang: string; input: SellerLessonInput },
): Promise<SellerLessonReply | null> {
  if (!maybeSellerLesson(a.input)) return null;
  if (!(await lessonsByBot(db, a.botId))) return null;
  const lang = langOf(a.lang);
  const say = (text: string, buttons: OutboundButton[] = []) => ({ text, buttons });
  const input = a.input;
  if (input.kind === "tap") {
    if (input.data.startsWith("lbv:")) return viewLesson(db, a.botId, lang, input.data.slice(4));
    const productId = input.data.slice(4);
    // Сообщение продавца — второй абзац вопроса (см. ниже), ссылку берём оттуда.
    const original = input.question?.split("\n\n").slice(1).join("\n\n");
    const lesson = lessonFromMessage(original);
    const course = UUID.test(productId)
      ? (await botLessonCourses(db, a.botId)).find((c) => c.id === productId)
      : undefined;
    if (!lesson || !course) return null;
    return addTo(db, a.botId, lang, course, lesson);
  }
  const lesson = lessonFromMessage(input.text ?? undefined);
  if (!lesson) return say(T.videoFile[lang]);
  const courses = await botLessonCourses(db, a.botId);
  if (courses.length === 0) return say(T.none[lang]);
  if (courses.length === 1) return addTo(db, a.botId, lang, courses[0]!, lesson);
  // Номер урока из подписи есть только в одном курсе — спрашивать нечего.
  const byNumber = await coursesWithNumber(db, a.botId, courses, lesson.title);
  if (byNumber.length === 1) return addTo(db, a.botId, lang, byNumber[0]!, lesson);
  return say(
    `${T.which[lang]}\n\n${(input.text ?? "").trim()}`.slice(0, 4096),
    courses
      .slice(0, COURSE_BUTTONS_MAX)
      .map((c) => ({ label: c.title.slice(0, 60), data: `lbb:${c.id}` })),
  );
}

async function addTo(
  db: V4Db,
  botId: string,
  lang: Lang,
  course: BotLessonCourse,
  lesson: { title: string; link: string },
): Promise<SellerLessonReply> {
  const r = await addBotLesson(db, {
    botId,
    productId: course.id,
    title: lesson.title,
    link: lesson.link,
    // Номер нового урока знает база: она подставит его вместо {no}, если подписи нет.
    fallback: T.fallback[lang],
  });
  if (!r.ok) {
    const why =
      r.reason === "full"
        ? T.full
        : r.reason === "videos_full"
          ? T.videosFull
          : r.reason === "bad_link"
            ? T.badLink
            : T.again;
    return { text: why[lang], buttons: [] };
  }
  const title = r.title;
  const head = fill((r.appended ? T.appended : T.added)[lang], {
    no: r.no,
    title,
    course: course.title,
  });
  return {
    text: [head, fill(T.where[lang], { no: r.no }), T.tip[lang]].join("\n\n"),
    buttons: [{ label: T.view[lang], data: `lbv:${r.lessonId}` }],
  };
}

async function viewLesson(
  db: V4Db,
  botId: string,
  lang: Lang,
  lessonId: string,
): Promise<SellerLessonReply> {
  if (!UUID.test(lessonId)) return { text: T.gone[lang], buttons: [] };
  const lessons = await listLessons(db, botId);
  const l = lessons.find((x) => x.id === lessonId);
  if (!l) return { text: T.gone[lang], buttons: [] };
  const no = lessons.filter((x) => x.productId === l.productId && x.position <= l.position).length;
  return {
    text: `📖 ${no}. ${l.title}${l.body ? `\n\n${l.body}` : ""}`.slice(0, 4096),
    buttons: l.link ? [{ label: T.open[lang], data: "", url: l.link }] : [],
  };
}
