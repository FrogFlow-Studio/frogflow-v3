import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const lang = z.enum(["ru", "kk", "en", "uz"]);

/** Уроки школы v4. Страница учеников и так закрыта без модуля курсов. */
export const v4SchoolFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ lang }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin();
    const { loadV4School } = await import("./v4-school.server");
    return loadV4School(ctx, data.lang);
  });

/** Домашка. Урок впереди без предыдущего получает lesson_locked. */
export const v4HomeworkFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        buyerId: z.string().uuid(),
        lessonId: z.string().uuid(),
        body: z.string().trim().min(1).max(4000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdmin();
    const by = await guards.adminActor();
    const { submitV4Homework } = await import("./v4-school.server");
    return submitV4Homework(ctx, { ...data, by });
  });

/** Сброс теста. Пишет только существующий SQL. */
export const v4QuizFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ buyerId: z.string().uuid(), lessonId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin();
    const { resetV4Quiz } = await import("./v4-school.server");
    return resetV4Quiz(ctx, data);
  });
