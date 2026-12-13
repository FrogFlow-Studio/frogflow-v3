import { parseQuiz, quizProblem, type LessonQuiz } from "@/core/courses/lesson-quiz";
import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";

/**
 * Потоки курса по расписанию (066): общая дата старта, уроки открываются на свой
 * день от старта; без потока — от начала доступа.
 */
export type CourseStream = {
  id: string;
  title: string;
  startsAt: string;
  enrollUntil: string | null;
  students: number;
  chatId: string | null;
};
export type StudentLesson = {
  id: string;
  title: string;
  position: number;
  opensAt: string;
  open: boolean;
  done: boolean;
};

const iso = (v: unknown) => new Date(String(v)).toISOString();

export async function listStreams(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<CourseStream[]> {
  const rows = await db.call("list_streams", { p_bot_id: botId, p_product_id: productId });
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    startsAt: iso(r.starts_at),
    enrollUntil: r.enroll_until == null ? null : iso(r.enroll_until),
    students: Number(r.students ?? 0),
    chatId: typeof r.chat_id === "string" ? r.chat_id : null,
  }));
}

export async function addStream(
  db: V4Db,
  input: {
    botId: string;
    productId: string;
    title: string;
    startsAt: string;
    enrollUntil: string | null;
    by: string;
  },
): Promise<
  { ok: true; id: string } | { ok: false; code: "no_product" | "bad_dates" | "too_many" }
> {
  const r = (
    await db.call("add_stream", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_title: input.title,
      p_starts_at: input.startsAt,
      p_enroll_until: input.enrollUntil,
      p_by: input.by,
    })
  )[0]?.add_stream;
  if (typeof r !== "string") throw serverFailure("v4.add_stream: пустой ответ");
  if (r === "no_product" || r === "bad_dates" || r === "too_many") return { ok: false, code: r };
  return { ok: true, id: r };
}

export async function deleteStream(db: V4Db, botId: string, streamId: string): Promise<boolean> {
  const r = (await db.call("delete_stream", { p_bot_id: botId, p_stream_id: streamId }))[0]
    ?.delete_stream;
  if (typeof r !== "boolean") throw serverFailure("v4.delete_stream: пустой ответ");
  return r;
}

export async function setLessonDay(
  db: V4Db,
  input: { botId: string; lessonId: string; day: number | null; by: string },
): Promise<{ ok: true } | { ok: false; code: "no_lesson" | "bad_day" }> {
  const r = (
    await db.call("set_lesson_day", {
      p_bot_id: input.botId,
      p_lesson_id: input.lessonId,
      p_day: input.day,
      p_by: input.by,
    })
  )[0]?.set_lesson_day;
  if (typeof r !== "string") throw serverFailure("v4.set_lesson_day: пустой ответ");
  return r === "ok" ? { ok: true } : { ok: false, code: r === "bad_day" ? "bad_day" : "no_lesson" };
}

export async function studentLessons(
  db: V4Db,
  input: { botId: string; buyerId: string; productId: string; now?: Date },
): Promise<StudentLesson[]> {
  const rows = await db.call("student_lessons", {
    p_bot_id: input.botId,
    p_buyer_id: input.buyerId,
    p_product_id: input.productId,
    ...(input.now ? { p_now: input.now.toISOString() } : {}),
  });
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    position: Number(r.position),
    opensAt: iso(r.opens_at),
    open: r.open === true,
    done: r.done === true,
  }));
}

/** Текст и ссылка урока (067); пусто — убрать. */
export async function setLessonContent(
  db: V4Db,
  input: { botId: string; lessonId: string; body: string | null; link: string | null; by: string },
): Promise<{ ok: true } | { ok: false; code: "no_lesson" | "bad_link" | "too_long" }> {
  const r = (
    await db.call("set_lesson_content", {
      p_bot_id: input.botId,
      p_lesson_id: input.lessonId,
      p_body: input.body,
      p_link: input.link,
      p_by: input.by,
    })
  )[0]?.set_lesson_content;
  if (typeof r !== "string") throw serverFailure("v4.set_lesson_content: пустой ответ");
  if (r === "ok") return { ok: true };
  return { ok: false, code: r === "bad_link" || r === "too_long" ? r : "no_lesson" };
}

/**
 * Тест к уроку (156), как в v3: до 10 вопросов, у каждого 2–6 вариантов и хотя бы
 * один верный, порог в процентах, лимит попыток и пауза по желанию. null — убрать
 * тест (урок снова закрывается кнопкой «Пройдено»). bad_quiz с номером вопроса —
 * что поправить. Ученик верных ответов не видит: оценивает сервер.
 */
export async function setLessonQuiz(
  db: V4Db,
  input: { botId: string; lessonId: string; quiz: unknown; by: string },
): Promise<
  | { ok: true; quiz: LessonQuiz | null }
  | { ok: false; code: "no_lesson" | "bad_quiz"; question?: number }
> {
  let quiz: LessonQuiz | null = null;
  if (input.quiz !== null && input.quiz !== undefined) {
    quiz = parseQuiz(input.quiz);
    // Разбор молча пропускает битые вопросы: сохраняем только то, что прислали целиком.
    const sent = (input.quiz as { questions?: unknown }).questions;
    const count = Array.isArray(sent) ? sent.length : 0;
    if (!quiz) return { ok: false, code: "bad_quiz", question: 1 };
    const problem = quizProblem(quiz);
    if (problem !== null) return { ok: false, code: "bad_quiz", question: problem };
    if (quiz.questions.length !== count)
      return { ok: false, code: "bad_quiz", question: firstBroken(input.quiz) };
  }
  const r = (
    await db.call("set_lesson_quiz", {
      p_bot_id: input.botId,
      p_lesson_id: input.lessonId,
      p_quiz: quiz,
      p_by: input.by,
    })
  )[0]?.set_lesson_quiz;
  if (typeof r !== "string") throw serverFailure("v4.set_lesson_quiz: пустой ответ");
  if (r === "ok") return { ok: true, quiz };
  return { ok: false, code: r === "bad_quiz" ? "bad_quiz" : "no_lesson" };
}

/** Номер первого присланного вопроса, который разбор отбросил бы как битый. */
function firstBroken(sent: unknown): number {
  const qs = (sent as { questions: unknown[] }).questions;
  const i = qs.findIndex((q) => parseQuiz({ questions: [q] }) === null);
  return i >= 0 ? i + 1 : Math.min(qs.length, 11);
}

/** Закрытый чат (068): id группы «-100…» или @имя; бот магазина — админ чата. */
export const CHAT_RE = /^(-100[0-9]{5,20}|@[A-Za-z0-9_]{5,32})$/;

export async function clubChatOf(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<string | null> {
  const r = (await db.call("club_chat_of", { p_bot_id: botId, p_product_id: productId }))[0]
    ?.club_chat_of;
  return typeof r === "string" ? r : null;
}

export async function setClubChat(
  db: V4Db,
  input: { botId: string; productId: string; chatId: string | null; by: string },
): Promise<{ ok: true } | { ok: false; code: "no_product" | "bad_chat" }> {
  const r = (
    await db.call("set_club_chat", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_chat_id: input.chatId,
      p_by: input.by,
    })
  )[0]?.set_club_chat;
  if (typeof r !== "string") throw serverFailure("v4.set_club_chat: пустой ответ");
  return r === "ok"
    ? { ok: true }
    : { ok: false, code: r === "bad_chat" ? "bad_chat" : "no_product" };
}

export async function setStreamChat(
  db: V4Db,
  input: { botId: string; streamId: string; chatId: string | null; by: string },
): Promise<{ ok: true } | { ok: false; code: "no_stream" | "bad_chat" }> {
  const r = (
    await db.call("set_stream_chat", {
      p_bot_id: input.botId,
      p_stream_id: input.streamId,
      p_chat_id: input.chatId,
      p_by: input.by,
    })
  )[0]?.set_stream_chat;
  if (typeof r !== "string") throw serverFailure("v4.set_stream_chat: пустой ответ");
  return r === "ok"
    ? { ok: true }
    : { ok: false, code: r === "bad_chat" ? "bad_chat" : "no_stream" };
}
