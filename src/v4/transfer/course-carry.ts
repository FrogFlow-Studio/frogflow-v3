import { cohortStart, enrollDeadline, localToInstant } from "@/core/courses/cohort";
import { isHttpsLink, lessonLinks, lessonOpensAfterDays, type Course } from "@/core/courses/course";
import { parseQuiz, type LessonQuiz } from "@/core/courses/lesson-quiz";

/**
 * Курс v3 → v4 (разбор 17.10, решение Якова 12.12). Чистая функция: из курса v3
 * (`app_settings.course_<товар>`) и прохождений (`course_run_<позиция>`) — что
 * записать в v4 (`v4.carry_course`, миграция 117) и что только назвать в отчёте.
 * Переносятся уроки (название, текст, ссылки, день открытия), тесты к урокам (156),
 * потоки с эфирами (157) и пройденные уроки. Домашние задания — позже (решение 12.12), файлы уроков остаются в
 * хранилище v3, видео в боте и закрытый канал — строкой «проверить». Доступ к курсу
 * в v4 бессрочный, как к файлу.
 */

export type CourseCarry = {
  productId: string;
  title: string;
  lessons: Array<{
    key: string;
    title: string;
    body: string | null;
    link: string | null;
    open_day: number | null;
  }>;
  streams: Array<{ key: string; title: string; starts_at: string; enroll_until: string | null }>;
  /** Эфиры потоков (157): ключ эфира и потока v3; пишет v4.carry_lives. */
  lives: Array<{
    id: string;
    stream: string;
    title: string;
    starts_at: string;
    duration_min: number | null;
    link: string | null;
    recording: string | null;
  }>;
  /** Тесты уроков (156): ключ урока v3 и вопросы; пишет v4.carry_lesson_quizzes. */
  quizzes: Array<{ key: string; quiz: LessonQuiz }>;
  done: Array<{ item: string; lessons: string[] }>;
  /** Что из курса не переносится, по-русски для отчёта. */
  left: string[];
};

export type V3CourseRun = { item: string; done: string[] };

const BODY_MAX = 4000;
const DAY_MAX = 365;

export function planCourseCarry(
  productId: string,
  title: string,
  course: Course,
  runs: V3CourseRun[],
  tz: string,
): CourseCarry {
  const left: string[] = [];
  const quizzes: CourseCarry["quizzes"] = [];
  const lessons = course.lessons.map((l, i) => {
    const name = l.title.trim().slice(0, 200);
    const links = lessonLinks(l).filter(isHttpsLink);
    const link = links[0] ?? null;
    const extra = links.slice(1);
    let body = l.text.trim() || null;
    if (extra.length > 0) {
      const withVideos = [body, ...extra].filter(Boolean).join("\n\n");
      if (withVideos.length <= BODY_MAX) body = withVideos;
      else left.push(`урок «${name}»: ещё видео (${extra.length}) не поместились в текст урока`);
    }
    if (body && body.length > BODY_MAX) {
      body = body.slice(0, BODY_MAX);
      left.push(`урок «${name}»: текст длиннее ${BODY_MAX} знаков обрезан`);
    }
    const days = lessonOpensAfterDays(course.schedule, i);
    let open_day: number | null = days > 0 ? days : null;
    if (days > DAY_MAX) {
      open_day = null;
      left.push(
        `урок «${name}»: открывался на ${days}-й день, в v4 не больше ${DAY_MAX} — открыт сразу`,
      );
    }
    if (l.files.length > 0)
      left.push(`урок «${name}»: файлы (${l.files.length}) остаются в хранилище v3`);
    if ((l.tgVideos?.length ?? 0) > 0)
      left.push(`урок «${name}»: видео в боте (${l.tgVideos!.length}) не переносятся`);
    if (l.homework) left.push(`урок «${name}»: домашнее задание — позже`);
    if (l.quiz) {
      const quiz = parseQuiz(l.quiz);
      if (quiz) quizzes.push({ key: l.id, quiz });
      else left.push(`урок «${name}»: тест не разобран, не перенесён`);
    }
    if (l.preview) left.push(`урок «${name}»: был открыт до покупки, в v4 — только после`);
    return { key: l.id, title: name, body, link, open_day };
  });
  if (course.schedule.mode === "tasks")
    left.push("уроки открывались по заданиям: в v4 открываются сразу");
  for (const [variant, t] of Object.entries(course.tariffs ?? {}))
    if (t.accessDays !== null)
      left.push(`тариф ${variant}: доступ был ${t.accessDays} дн., в v4 бессрочный`);
  if (course.channel) left.push("закрытый канал курса: подключить в v4 вручную");
  if (course.tutor) left.push("ИИ-наставник курса не переносится");

  const streams: CourseCarry["streams"] = [];
  const lives: CourseCarry["lives"] = [];
  for (const c of course.cohorts ?? []) {
    const start = cohortStart(c, tz);
    const until = c.enrollUntil ? enrollDeadline(c, tz) : null;
    if (!Number.isFinite(start.getTime()) || (until && !Number.isFinite(until.getTime()))) {
      left.push(`поток «${c.title}»: дата не разобрана, не перенесён`);
      continue;
    }
    if (until && until.getTime() > start.getTime() + DAY_MAX * 86_400_000) {
      left.push(`поток «${c.title}»: набор дольше года после старта, не перенесён`);
      continue;
    }
    streams.push({
      key: c.id,
      title: c.title.trim().slice(0, 80),
      starts_at: start.toISOString(),
      enroll_until: until ? until.toISOString() : null,
    });
    if (c.chat) left.push(`поток «${c.title}»: чат потока подключить в v4 вручную`);
    for (const l of c.lives ?? []) {
      const at = localToInstant(l.at, tz);
      if (!Number.isFinite(at.getTime())) {
        left.push(`эфир «${l.title}»: дата не разобрана, не перенесён`);
        continue;
      }
      lives.push({
        id: l.id,
        stream: c.id,
        title: l.title.trim().slice(0, 200),
        starts_at: at.toISOString(),
        duration_min: l.durationMin ?? null,
        link: l.link,
        recording: l.recording ?? null,
      });
    }
  }

  const keys = new Set(lessons.map((l) => l.key));
  const done = runs
    .map((r) => ({ item: r.item, lessons: r.done.filter((k) => keys.has(k)) }))
    .filter((r) => r.lessons.length > 0);
  return { productId, title, lessons, streams, lives, quizzes, done, left };
}
