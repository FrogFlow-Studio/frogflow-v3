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

const weekDay = z
  .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
  .optional();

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
              day: weekDay,
              sample: z.boolean().optional(),
            }),
          )
          .max(50),
        links: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(80),
              url: z.string().max(500),
              day: weekDay,
              sample: z.boolean().optional(),
            }),
          )
          .max(50),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { saveGradeWeek } = await import("./grade-subs.server");
    return saveGradeWeek(ctx, data);
  });

/** Отправить материалы этой недели (или выбранного дня) себе в Telegram для проверки. */
export const testGradeWeekFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    cell
      .extend({
        day: z
          .union([
            z.literal(0),
            z.literal(1),
            z.literal(2),
            z.literal(3),
            z.literal(4),
            z.literal(5),
          ])
          .optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { adminIdentity } = await import("@/app/auth/guards.server");
    const me = await adminIdentity();
    const isOwner = Boolean(me && me.username === ctx.tenant.settings.admin?.username);
    const { testGradeWeek } = await import("./grade-subs.server");
    return testGradeWeek(ctx, data, isOwner);
  });

const actor = async () => (await import("@/app/auth/guards.server")).adminActor();
const reason = z.string().trim().min(1).max(200);
const tg = z.number().int().positive();

/** Выдать подписчику недели класса вручную (подарок, компенсация, продление). */
export const grantGradeWeeksFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        telegramId: tg,
        classId: z.string().max(12),
        weeks: z.number().int().min(1).max(16),
        reason,
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { grantGradeWeeks } = await import("./grade-subs.server");
    return grantGradeWeeks(ctx, data, await actor());
  });

/** Отменить ручную выдачу недель. */
export const revokeGradeGrantFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ telegramId: tg, grantId: z.string().max(20), reason }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { revokeGradeGrant } = await import("./grade-subs.server");
    return revokeGradeGrant(ctx, data, await actor());
  });

/** Перенести покупку подписки в другой класс. */
export const moveGradeItemFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({ telegramId: tg, itemId: z.string().max(40), to: z.string().max(12), reason })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { moveGradeItem } = await import("./grade-subs.server");
    return moveGradeItem(ctx, data, await actor());
  });

const price = z.number().int().min(1).max(10_000_000).optional();

/** Создать товары класса (неделя, месяц, четверть) и привязать их. */
export const createGradeProductsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        classId: z.string().max(12),
        prices: z.object({ week: price, month: price, quarter: price }),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { createGradeProducts } = await import("./grade-subs.server");
    return { ok: true, config: await createGradeProducts(ctx, data) };
  });

/** Обновить цены привязанных товаров класса (неделя, месяц, четверть). */
export const updateGradePricesFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        classId: z.string().max(12),
        prices: z.object({ week: price, month: price, quarter: price }),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { updateGradePrices } = await import("./grade-subs.server");
    return updateGradePrices(ctx, data);
  });

/** Открыть неделю досрочно или вернуть открытие по расписанию. */
export const toggleGradeWeekOpenFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ weekKey: z.string().max(30), open: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { toggleGradeWeekOpen } = await import("./grade-subs.server");
    return toggleGradeWeekOpen(ctx, data);
  });

/** Поставить товарам подписки ссылку «вход в бота». */
export const fixGradeLinksFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await adminLevel();
  const { fixGradeLinks } = await import("./grade-subs.server");
  return fixGradeLinks(ctx);
});

/** Сообщение подписчикам класса (каждому один раз). */
export const gradeBroadcastFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().regex(/^[a-z0-9]{6,24}$/),
        classId: z.string().max(12),
        audience: z.enum(["active", "ended", "all"]),
        text: z.string().trim().min(1).max(2000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { gradeBroadcast } = await import("./grade-subs.server");
    return gradeBroadcast(ctx, data);
  });
