import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const lang = z.enum(["ru", "kk", "en", "uz"]);

/** Уроки школы v4. Страница учеников и так закрыта без модуля курсов. */
export const v4SchoolFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ lang }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", undefined, { v4: true });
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
    const ctx = await guards.requireAdminModule("courses", "manager", { v4: true });
    // В учёте домашки видно, что сдал продавец за ученика, а не сам ученик.
    const by = await sellerBy();
    const { submitV4Homework } = await import("./v4-school.server");
    return submitV4Homework(ctx, { ...data, by });
  });

/** Подпись журнала собирает сервер. Браузер строку `seller:` не присылает. */
async function sellerBy(): Promise<string> {
  const guards = await import("@/app/auth/guards.server");
  const actor = await guards.adminActor({ v4: true });
  const name = actor.startsWith("admin:") ? actor.slice(6) : actor;
  return `seller:${name}`;
}

/** Сброс теста. Пишет только существующий SQL. */
export const v4QuizFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ buyerId: z.string().uuid(), lessonId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", "manager", { v4: true });
    const { resetV4Quiz } = await import("./v4-school.server");
    return resetV4Quiz(ctx, { ...data, by: await sellerBy() });
  });

/** Пауза теста. Та же дверь, что у сброса. */
export const v4PauseFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ buyerId: z.string().uuid(), lessonId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", "manager", { v4: true });
    const { pauseV4Quiz } = await import("./v4-school.server");
    return pauseV4Quiz(ctx, { ...data, by: await sellerBy() });
  });

/** Карточка ученика: имя, уроки, срок, язык. Новую строку не создаёт. */
export const v4StudentFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ buyerId: z.string().uuid(), lang }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", undefined, { v4: true });
    const { loadV4Student } = await import("./v4-school.server");
    return loadV4Student(ctx, data);
  });

/** Сертификат один на ученика и курс. Второе открытие вторую грамоту не пишет. */
export const v4CertificateFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        buyerId: z.string().uuid(),
        productId: z.string().uuid(),
        holder: z.string().trim().min(1).max(120),
        lang,
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", "manager", { v4: true });
    const { issueV4Certificate } = await import("./v4-school.server");
    const { storefrontBase } = await import("@/core/tenant/custom-domain");
    return issueV4Certificate(ctx, { ...data, shopBase: storefrontBase(ctx.tenant, ctx.appUrl) });
  });

/** Продление пишет новую строку доступа. Срок присылает форма, подпись — нет. */
export const v4ExtendFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ accessId: z.string().uuid(), endsAt: z.string().datetime() }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("courses", "manager", { v4: true });
    const { extendV4Access } = await import("./v4-school.server");
    return extendV4Access(ctx, { ...data, by: await sellerBy() });
  });
