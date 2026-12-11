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
