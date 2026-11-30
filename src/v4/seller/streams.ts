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
};
export type StudentLesson = {
  id: string;
  title: string;
  position: number;
  opensAt: string;
  open: boolean;
  done: boolean;
};
export const STREAMS_MAX = 20;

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
