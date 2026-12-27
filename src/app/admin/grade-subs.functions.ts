import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * «Классы и недели» — персональный модуль подписок по классам
 * (settings.grade_subs, ставит оператор). Чтение — ролям магазина, правка
 * настройки — владельцу и администратору, файлы недель — с роли «менеджер».
 */
const admin = async () => (await import("@/app/auth/guards.server")).requireAdmin();
const adminLevel = async () => (await import("@/app/auth/guards.server")).requireAdminRole("admin");
const manager = async () => (await import("@/app/auth/guards.server")).requireAdminRole("manager");

/** Четверти, классы, товары, заполненность недель и подписчики. */
export const gradeSubsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await admin();
  const { gradeSubsPage } = await import("./grade-subs.server");
  return gradeSubsPage(ctx);
});

/** Сохранить четверти, классы, предметы и товары подписки. */
export const saveGradeSubsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ config: z.unknown() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { saveGradeConfig } = await import("./grade-subs.server");
    return { ok: true, config: await saveGradeConfig(ctx, data.config) };
  });

const cell = z.object({
  classId: z.string().max(12),
  subjectId: z.string().max(12),
  weekKey: z.string().max(30),
});

/** Материалы одной клетки «предмет × неделя». */
export const gradeWeekFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => cell.parse(d))
  .handler(async ({ data }) => {
    const ctx = await admin();
    const { gradeWeekMaterials } = await import("./grade-subs.server");
    return gradeWeekMaterials(ctx, data);
  });

/** Заменить файлы и ссылки недели предмета. */
export const saveGradeWeekFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    cell
      .extend({
        files: z
          .array(
            z.object({
              path: z.string().max(200),
              name: z.string().trim().min(1).max(120),
              size: z.number().int().nonnegative().nullable(),
            }),
          )
          .max(50),
        links: z
          .array(z.object({ title: z.string().trim().min(1).max(80), url: z.string().max(500) }))
          .max(50),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { saveGradeWeek } = await import("./grade-subs.server");
    return saveGradeWeek(ctx, data);
  });
