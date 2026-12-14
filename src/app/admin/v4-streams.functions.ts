import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Потоки курса по расписанию (066): смотреть — вся команда; заводить и удалять
 * потоки, ставить день открытия урока — менеджер и выше.
 */
export const v4StreamsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", undefined, { v4: true });
    const { loadV4Streams } = await import("./v4-streams.server");
    return loadV4Streams(ctx, data.productId);
  });

export const v4AddStreamFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        title: z.string().trim().min(1).max(80),
        startsAt: z.string().datetime({ offset: true }),
        enrollUntil: z.string().datetime({ offset: true }).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("courses", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { addV4Stream } = await import("./v4-streams.server");
    return addV4Stream(ctx, { ...data, by });
  });

export const v4DeleteStreamFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", "manager", { v4: true });
    const { deleteV4Stream } = await import("./v4-streams.server");
    return deleteV4Stream(ctx, data.id);
  });

export const v4LessonDayFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({ lessonId: z.string().uuid(), day: z.number().int().min(0).max(365).nullable() })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("courses", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { setV4LessonDay } = await import("./v4-streams.server");
    return setV4LessonDay(ctx, { ...data, by });
  });

/** Текст и ссылка урока (067): ученик видит их в кабинете, когда урок открылся. */
export const v4LessonContentFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        lessonId: z.string().uuid(),
        body: z.string().max(4000).nullable(),
        link: z.string().max(500).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("courses", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { setV4LessonContent } = await import("./v4-streams.server");
    return setV4LessonContent(ctx, { ...data, by });
  });

/**
 * Тест к уроку (156): ученик проходит его в чате бота, урок засчитывает только
 * пройденный тест. Вопросы проверяет сервер (quizProblem), null — убрать тест.
 */
export const v4LessonQuizFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        lessonId: z.string().uuid(),
        quiz: z
          .object({
            questions: z
              .array(
                z.object({
                  text: z.string().max(300),
                  options: z.array(z.string().max(150)).max(6),
                  correct: z.array(z.number().int().min(0).max(5)).max(6),
                }),
              )
              .min(1)
              .max(10),
            pass: z.number().int().min(1).max(100),
            maxAttempts: z.number().int().min(1).max(20).optional(),
            pauseMin: z.number().int().min(1).max(1440).optional(),
          })
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("courses", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { setV4LessonQuiz } = await import("./v4-streams.server");
    const r = await setV4LessonQuiz(ctx, { ...data, by });
    return r.ok ? { ok: true as const } : r;
  });

/** Эфиры курса (157): смотреть — вся команда, править — менеджер и выше. */
export const v4LivesFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", undefined, { v4: true });
    const { loadV4Lives } = await import("./v4-streams.server");
    return loadV4Lives(ctx, data.productId);
  });

export const v4SaveLiveFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        streamId: z.string().uuid().nullable(),
        id: z.string().uuid(),
        title: z.string().trim().min(1).max(200),
        startsAt: z.string().datetime({ offset: true }),
        durationMin: z.number().int().min(15).max(720).nullable(),
        link: z.string().trim().max(500).nullable(),
        recording: z.string().trim().max(500).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("courses", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { saveV4Live } = await import("./v4-streams.server");
    return saveV4Live(ctx, { ...data, by });
  });

export const v4DeleteLiveFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", "manager", { v4: true });
    const { deleteV4Live } = await import("./v4-streams.server");
    return deleteV4Live(ctx, data.id);
  });

const chatId = z.string().trim().max(40).nullable();

/** Закрытый чат клуба (068): ученик с живым доступом получает одноразовую ссылку. */
export const v4ClubChatFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid(), chatId }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("courses", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { setV4ClubChat } = await import("./v4-streams.server");
    return setV4ClubChat(ctx, { ...data, by });
  });

/**
 * Боты чатов клуба (170): кто шлёт ссылки и исключает, админ ли он в чате.
 * Смотреть — вся команда; спрашивает Telegram, ничего не меняет.
 */
export const v4ClubBotsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", undefined, { v4: true });
    const { loadV4ClubBots } = await import("./v4-streams.server");
    return loadV4ClubBots(ctx, data.productId);
  });

/** Свой чат потока (068): вместо чата клуба для учеников этого потока. */
export const v4StreamChatFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ streamId: z.string().uuid(), chatId }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("courses", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { setV4StreamChat } = await import("./v4-streams.server");
    return setV4StreamChat(ctx, { ...data, by });
  });
