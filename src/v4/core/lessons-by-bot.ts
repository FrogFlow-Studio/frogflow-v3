import { lessonIndexByNumber, lessonNumberOf } from "@/core/courses/lesson-by-bot";
import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "./db";
import { listLessons } from "./platform";

/**
 * Урок сообщением боту (172), как v3 delivery.lessons_by_bot: продавец шлёт
 * своему боту в личку ссылку с подписью «1.2 Материалы» — урок в курс. Видео
 * файлом у урока v4 нет (только текст и ссылка, 067), поэтому — ссылкой.
 */

export async function lessonsByBot(db: V4Db, botId: string): Promise<boolean> {
  return (await db.call("lessons_by_bot", { p_bot_id: botId }))[0]?.lessons_by_bot === true;
}

export async function setLessonsByBot(
  db: V4Db,
  input: { botId: string; on: boolean },
): Promise<boolean> {
  const r = (await db.call("set_lessons_by_bot", { p_bot_id: input.botId, p_on: input.on }))[0]
    ?.set_lessons_by_bot;
  if (typeof r !== "boolean") throw serverFailure("v4.set_lessons_by_bot: пустой ответ");
  return r;
}

export type BotLessonCourse = { id: string; title: string };

/** Курсы магазина с уроками (товар-файл или клуб), по названию. */
export async function botLessonCourses(db: V4Db, botId: string): Promise<BotLessonCourse[]> {
  const rows = await db.call("bot_lesson_courses", { p_bot_id: botId });
  return rows.map((r) => ({ id: String(r.id), title: String(r.title) }));
}

export type BotLessonResult =
  | { ok: true; no: number; title: string; appended: boolean; lessonId: string }
  | { ok: false; reason: "full" | "again" | "videos_full" | "bad_link" };

/**
 * Урок с номером из подписи («1.1» → «Модуль 1 · 1.1. …»), иначе последний
 * урок с той же подписью, иначе новый в конец. Номер ищется в коде (как v3),
 * остальное — в одной записи базы под замком курса.
 */
export async function addBotLesson(
  db: V4Db,
  input: { botId: string; productId: string; title: string; link: string; fallback: string },
): Promise<BotLessonResult> {
  const num = lessonNumberOf(input.title);
  let target: string | null = null;
  if (num) {
    const lessons = (await listLessons(db, input.botId))
      .filter((l) => l.productId === input.productId)
      .sort((a, b) => a.position - b.position);
    const at = lessonIndexByNumber(
      lessons.map((l) => l.title),
      num,
    );
    target = at >= 0 ? lessons[at]!.id : null;
  }
  const r = (
    await db.call("add_bot_lesson", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_title: input.title,
      p_link: input.link,
      p_target: target,
      p_fallback: input.fallback,
    })
  )[0]?.add_bot_lesson as Record<string, unknown> | null | undefined;
  if (!r || typeof r.ok !== "boolean") throw serverFailure("v4.add_bot_lesson: пустой ответ");
  if (!r.ok) {
    const reason = String(r.reason);
    if (
      reason === "full" ||
      reason === "again" ||
      reason === "videos_full" ||
      reason === "bad_link"
    )
      return { ok: false, reason };
    throw serverFailure(`v4.add_bot_lesson: неизвестный ответ ${reason}`);
  }
  return {
    ok: true,
    no: Number(r.no),
    title: String(r.title),
    appended: r.appended === true,
    lessonId: String(r.lesson_id),
  };
}

/** Курсы, где есть урок с номером из подписи: если такой один — спрашивать не нужно. */
export async function coursesWithNumber(
  db: V4Db,
  botId: string,
  courses: BotLessonCourse[],
  caption: string,
): Promise<BotLessonCourse[]> {
  const num = lessonNumberOf(caption);
  if (!num) return [];
  const lessons = await listLessons(db, botId);
  return courses.filter(
    (c) =>
      lessonIndexByNumber(
        lessons
          .filter((l) => l.productId === c.id)
          .sort((a, b) => a.position - b.position)
          .map((l) => l.title),
        num,
      ) >= 0,
  );
}
