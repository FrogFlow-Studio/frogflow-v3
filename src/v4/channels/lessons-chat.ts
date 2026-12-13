import type { V4Db } from "../core/db";
import type { CardButton, CardChannel, CardLang, ShopCard } from "./card";
import { CATALOG, LESSON_CHAT_TEXTS, LESSON_QUIZ_TEXTS } from "./buyer-texts";

const {
  MINE,
  NONE,
  OPENS,
  DONE_MARK,
  MATERIAL,
  DONE_BTN,
  ALL,
  MARKED,
  CLOSED_YET,
  NO_ACCESS,
  OPENED,
  AHEAD,
  NO_TEXT,
  REST,
  FULL,
} = LESSON_CHAT_TEXTS;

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
  /** У урока есть тест (156): засчитывает его только пройденный тест. */
  quiz: boolean;
};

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
    quiz: r.quiz === true,
  }));
}

export async function completeFromChat(
  db: V4Db,
  input: { botId: string; buyerId: string; lessonId: string; now?: Date },
): Promise<"ok" | "already" | "closed" | "quiz" | "no_access"> {
  const r = (
    await db.call("buyer_complete_lesson", {
      p_bot_id: input.botId,
      p_buyer_id: input.buyerId,
      p_lesson_id: input.lessonId,
      ...(input.now ? { p_now: input.now.toISOString() } : {}),
    })
  )[0]?.buyer_complete_lesson;
  return r === "ok" || r === "already" || r === "closed" || r === "quiz" ? r : "no_access";
}

/** Список: по курсам, у каждого урока отметка; кнопки — открытые непройденные сначала. */
export function lessonsCard(lessons: BuyerLesson[], lang: CardLang, tz?: string): ShopCard {
  if (!lessons.length)
    return {
      screen: "catalog",
      text: NONE[lang],
      buttons: [{ label: CATALOG[lang], data: "cart" }],
    };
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

/**
 * Подсказка над уроком, открытым по дате раньше предыдущего (разбор 17.1). Как в
 * v3 (режимы «все сразу» и «по дням»): дату решает продавец, цепочки нет —
 * урок открывается, покупателю только напоминание.
 */
export function lessonAheadNote(lang: CardLang): string {
  return AHEAD[lang];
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
  // Урок с тестом засчитывает тест (156): вместо «Пройдено» — «Пройти тест».
  if (!lesson.done)
    buttons.push(
      lesson.quiz
        ? { label: LESSON_QUIZ_TEXTS.BTN[lang], data: `lq:${lesson.lessonId}` }
        : { label: DONE_BTN[lang], data: `ldone:${lesson.lessonId}` },
    );
  buttons.push({ label: ALL[lang], data: "lessons" });
  return { screen: "lesson", text, buttons };
}

export const lessonMarked = (lang: CardLang) => MARKED[lang];

/** «Пройдено» у урока с тестом: засчитывает только тест. */
export const lessonQuizNeeded = (lang: CardLang) => LESSON_QUIZ_TEXTS.NEEDED[lang];
