import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * «Свой бот»: сборка по описанию, правки словами, запуск и откат. Собирать может менеджер,
 * запускать и откатывать — администратор. Раздел скрыт до settings.builder_on.
 */
const manager = async () => (await import("@/app/auth/guards.server")).requireAdminRole("manager");
const adminLevel = async () => (await import("@/app/auth/guards.server")).requireAdminRole("admin");

const draftId = z.string().min(1).max(60);

/** Черновик своего бота: вопросы ИИ, готовность, проверки, версия в работе. */
export const builderStateFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await manager();
  const { builderState } = await import("./builder.server");
  return builderState(ctx);
});

/** Описать бота словами: начинает новый черновик вместо прежнего. */
export const describeBotFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ description: z.string().trim().min(10).max(4000) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { describeBot } = await import("./builder.server");
    return { result: await describeBot(ctx, data.description) };
  });

/** Ответить на вопросы ИИ о будущем боте. */
export const answerBuilderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ draftId, answers: z.array(z.string().max(1000)).max(4) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { answerBuilder } = await import("./builder.server");
    return { result: await answerBuilder(ctx, data.draftId, data.answers) };
  });

/** Попросить ИИ изменить собранного бота словами. */
export const editBuilderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ draftId, instruction: z.string().trim().min(3).max(1500) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { askEdit } = await import("./builder.server");
    return { result: await askEdit(ctx, data.draftId, data.instruction) };
  });

/** Сделать следующий шаг сборки бота (один платный вызов ИИ). */
export const advanceBuilderFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await manager();
  const { advanceBuilder } = await import("./builder.server");
  return { result: await advanceBuilder(ctx) };
});

/** Отменить последнюю правку бота. */
export const undoBuilderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ draftId }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { undoBuilder } = await import("./builder.server");
    return { result: await undoBuilder(ctx, data.draftId) };
  });

/** Остановить сборку или правку, которая сейчас идёт. */
export const cancelBuilderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ draftId }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { cancelBuilder } = await import("./builder.server");
    return { result: await cancelBuilder(ctx, data.draftId) };
  });

/** Запустить собранного бота для клиентов. */
export const publishBuilderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ draftId }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { adminActor } = await import("@/app/auth/guards.server");
    const { publishBuilder } = await import("./builder.server");
    return publishBuilder(ctx, data.draftId, await adminActor());
  });

/** Вернуть прежнюю версию своего бота или обычного бота магазина (version: null). */
export const rollbackBuilderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ version: z.number().int().positive().nullable() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { rollbackBuilder } = await import("./builder.server");
    return rollbackBuilder(ctx, data.version);
  });

/** Версии своего бота, от новых к старым. */
export const builderVersionsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ before: z.number().int().positive().optional() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { builderVersions } = await import("./builder.server");
    return builderVersions(ctx, data.before);
  });
