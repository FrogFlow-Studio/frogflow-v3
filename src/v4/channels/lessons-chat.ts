import type { V4Db } from "../core/db";
import type { CardButton, CardChannel, CardLang, ShopCard } from "./card";

/**
 * Уроки в чате бота (069): «уроки» — список уроков ученика по живым доступам,
 * кнопка lesson:<id> — урок с текстом и ссылкой (если открылся), ldone:<id> —
 * «Пройдено». Закрытый урок показывает дату открытия, без текста и ссылки.
 */
export type BuyerLesson = {
  course: string;
  lessonId: string;
  title: string;
  position: number;
  opensAt: string;
  open: boolean;
  done: boolean;
  body: string | null;
  link: string | null;
};

type L = Record<CardLang, string>;
const MINE: L = {
  ru: "Ваши уроки",
  kk: "Сіздің сабақтарыңыз",
  en: "Your lessons",
  uz: "Darslaringiz",
};
const NONE: L = {
  ru: "Курсов с открытым доступом у вас пока нет. Вот каталог:",
  kk: "Сізде әзірге қолжетімді курс жоқ. Міне, каталог:",
  en: "You don't have any courses with access yet. Here is the catalog:",
  uz: "Sizda hali ochiq kurs yoʻq. Mana katalog:",
};
const OPENS: L = { ru: "откроется", kk: "ашылады", en: "opens", uz: "ochiladi" };
const DONE_MARK: L = { ru: "пройден", kk: "өтілді", en: "done", uz: "oʻtildi" };
const MATERIAL: L = {
  ru: "Открыть материал",
  kk: "Материалды ашу",
  en: "Open material",
  uz: "Materialni ochish",
};
const DONE_BTN: L = { ru: "Пройдено", kk: "Өттім", en: "Done", uz: "Oʻtdim" };
const ALL: L = { ru: "Все уроки", kk: "Барлық сабақтар", en: "All lessons", uz: "Barcha darslar" };
const MARKED: L = {
  ru: "Отметили: урок пройден.",
  kk: "Белгіледік: сабақ өтілді.",
  en: "Marked: lesson done.",
  uz: "Belgiladik: dars oʻtildi.",
};
const CLOSED_YET: L = {
  ru: "Урок ещё не открылся, откроется {date}.",
  kk: "Сабақ әлі ашылмады, {date} ашылады.",
  en: "This lesson isn't open yet, it opens on {date}.",
  uz: "Dars hali ochilmagan, {date} ochiladi.",
};
const NO_ACCESS: L = {
  ru: "Доступа к этому уроку нет. Напишите «уроки», чтобы увидеть свои.",
  kk: "Бұл сабаққа қолжетімділік жоқ. Өз сабақтарыңызды көру үшін «сабақтар» деп жазыңыз.",
  en: "You don't have access to this lesson. Write “lessons” to see yours.",
  uz: "Bu darsga ruxsat yoʻq. Oʻz darslaringizni koʻrish uchun «darslar» deb yozing.",
};
const OPENED: L = {
  ru: "Урок открыт",
  kk: "Сабақ ашылды",
  en: "Lesson is open",
  uz: "Dars ochildi",
};
const AHEAD: L = {
  ru: "Сначала пройдите предыдущий урок. Этот пока закрыт.",
  kk: "Алдымен алдыңғы сабақты өтіңіз. Бұл әзірге жабық.",
  en: "Finish the previous lesson first. This one stays closed.",
  uz: "Avval oldingi darsni o'ting. Bu hozircha yopiq.",
};
const NO_TEXT: L = {
  ru: "Материал урока пришлёт продавец.",
  kk: "Сабақ материалын сатушы жібереді.",
  en: "The seller will send the lesson material.",
  uz: "Dars materialini sotuvchi yuboradi.",
};
const REST: L = {
  ru: "Текст длиннее сообщения. Полностью урок — в кабинете.",
  kk: "Мәтін хабарламадан ұзын. Сабақтың толық нұсқасы — кабинетте.",
  en: "The text is longer than a message. The full lesson is in your cabinet.",
  uz: "Matn xabardan uzun. Darsning toʻliq matni — kabinetda.",
};
const FULL: L = {
  ru: "Полный текст",
  kk: "Толық мәтін",
  en: "Full text",
  uz: "Toʻliq matn",
};
const CART: L = { ru: "Каталог", kk: "Каталог", en: "Catalog", uz: "Katalog" };

const WORDS = new Set([
  "уроки",
  "урок",
  "мои уроки",
  "мой курс",
  "сабақ",
  "сабақтар",
  "сабақтарым",
  "lessons",
  "lesson",
  "my lessons",
  "dars",
  "darslar",
  "darslarim",
]);

const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Вся реплика — «уроки» на одном из 4 языков. */
export function isLessonsWord(text: string): boolean {
  return WORDS.has(norm(text));
}

/** Telegram держит 4096 знаков, Direct — около 1000: длинный текст урока режем честно. */
const TEXT_MAX: Record<CardChannel, number> = { telegram: 3500, instagram: 800, whatsapp: 800 };

/** Дата «откроется» в днях магазина (разбор 06.12, 17.7); пояс неизвестен — Алматы. */
const day = (iso: string, lang: CardLang, tz = "Asia/Almaty") => {
  const opts = { day: "2-digit", month: "2-digit", year: "numeric" } as const;
  const locale = lang === "uz" ? "uz-UZ" : lang;
  try {
    return new Date(iso).toLocaleDateString(locale, { ...opts, timeZone: tz });
  } catch {
    return new Date(iso).toLocaleDateString(locale, { ...opts, timeZone: "Asia/Almaty" });
  }
};

export async function buyerLessons(
  db: V4Db,
  botId: string,
  buyerId: string,
  now?: Date,
): Promise<BuyerLesson[]> {
  const rows = await db.call("buyer_lessons", {
    p_bot_id: botId,
    p_buyer_id: buyerId,
    ...(now ? { p_now: now.toISOString() } : {}),
  });
  return rows.map((r) => ({
    course: String(r.course),
    lessonId: String(r.lesson_id),
    title: String(r.title),
    position: Number(r.position),
    opensAt: new Date(String(r.opens_at)).toISOString(),
    open: r.open === true,
    done: r.done === true,
    body: typeof r.body === "string" ? r.body : null,
    link: typeof r.link === "string" ? r.link : null,
  }));
}

export async function completeFromChat(
  db: V4Db,
  input: { botId: string; buyerId: string; lessonId: string; now?: Date },
): Promise<"ok" | "already" | "closed" | "no_access"> {
  const r = (
    await db.call("buyer_complete_lesson", {
      p_bot_id: input.botId,
      p_buyer_id: input.buyerId,
      p_lesson_id: input.lessonId,
      ...(input.now ? { p_now: input.now.toISOString() } : {}),
    })
  )[0]?.buyer_complete_lesson;
  return r === "ok" || r === "already" || r === "closed" ? r : "no_access";
}

/** Список: по курсам, у каждого урока отметка; кнопки — открытые непройденные сначала. */
export function lessonsCard(lessons: BuyerLesson[], lang: CardLang, tz?: string): ShopCard {
  if (!lessons.length)
    return { screen: "catalog", text: NONE[lang], buttons: [{ label: CART[lang], data: "cart" }] };
  const lines = [MINE[lang]];
  let course = "";
  for (const l of lessons) {
    if (l.course !== course) {
      course = l.course;
      lines.push("", `«${course}»`);
    }
    const mark = l.done
      ? ` ✓ ${DONE_MARK[lang]}`
      : l.open
        ? ""
        : ` · ${OPENS[lang]} ${day(l.opensAt, lang, tz)}`;
    lines.push(`${l.position}. ${l.title}${mark}`);
  }
  const open = lessons.filter((l) => l.open);
  const order = [...open.filter((l) => !l.done), ...open.filter((l) => l.done)];
  const buttons: CardButton[] = order.slice(0, 8).map((l) => ({
    label: `${l.position}. ${l.title}`.slice(0, 60),
    data: `lesson:${l.lessonId}`,
  }));
  return { screen: "lesson", text: lines.join("\n"), buttons };
}

/** В том же курсе есть более ранний урок, который ещё не пройден. */
export function earlierUndone(lessons: BuyerLesson[], lesson: BuyerLesson): boolean {
  return lessons.some((l) => l.course === lesson.course && l.position < lesson.position && !l.done);
}

export function lessonAheadCard(lang: CardLang): ShopCard {
  return {
    screen: "lesson",
    text: AHEAD[lang],
    buttons: [{ label: ALL[lang], data: "lessons" }],
  };
}

/** Текст урока не влезает в одно сообщение канала (разбор 06.12, 17.2). */
export const lessonCut = (lesson: BuyerLesson, channel: CardChannel): boolean =>
  !!lesson.body && lesson.body.length > TEXT_MAX[channel];

/** Один урок. null у lesson — доступа нет. fullUrl — ссылка в кабинет, если текст обрезан. */
export function lessonChatCard(
  lesson: BuyerLesson | null,
  lang: CardLang,
  channel: CardChannel,
  note?: string,
  tz?: string,
  fullUrl?: string,
): ShopCard {
  if (!lesson) return { screen: "lesson", text: NO_ACCESS[lang], buttons: [] };
  const head = `«${lesson.course}»\n${lesson.position}. ${lesson.title}`;
  if (!lesson.open)
    return {
      screen: "lesson",
      text: `${head}\n\n${CLOSED_YET[lang].replace("{date}", day(lesson.opensAt, lang, tz))}`,
      buttons: [{ label: ALL[lang], data: "lessons" }],
    };
  const max = TEXT_MAX[channel];
  const body = lesson.body
    ? lesson.body.length > max
      ? `${lesson.body.slice(0, max)}…\n\n${REST[lang]}`
      : lesson.body
    : lesson.link
      ? ""
      : NO_TEXT[lang];
  const text = [OPENED[lang], head, body, note ?? (lesson.done ? `✓ ${DONE_MARK[lang]}` : "")]
    .filter(Boolean)
    .join("\n\n");
  const buttons: CardButton[] = [];
  if (lesson.link)
    buttons.push({ label: MATERIAL[lang], data: `lesson:${lesson.lessonId}`, url: lesson.link });
  if (fullUrl && lessonCut(lesson, channel))
    buttons.push({ label: FULL[lang], data: `lesson:${lesson.lessonId}`, url: fullUrl });
  if (!lesson.done) buttons.push({ label: DONE_BTN[lang], data: `ldone:${lesson.lessonId}` });
  buttons.push({ label: ALL[lang], data: "lessons" });
  return { screen: "lesson", text, buttons };
}

export const lessonMarked = (lang: CardLang) => MARKED[lang];
