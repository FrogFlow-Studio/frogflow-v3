import { GOALS } from "@/core/builder/build/goals";
import { TEMPLATE_IDS } from "@/core/builder/build/templates";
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
  const { adminRole } = await import("@/app/auth/guards.server");
  const { roleAllows } = await import("@/core/auth/roles");
  const [state, role] = await Promise.all([builderState(ctx), adminRole()]);
  return { ...state, canLaunch: roleAllows(role, "admin") };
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

/** Начать своего бота с готового: запись, заявки, опрос или билеты. ИИ не нужен. */
export const startTemplateFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        template: z.enum(TEMPLATE_IDS),
        // Что бот должен делать: из этого собирается первая схема вместо пустого листа.
        goals: z.array(z.enum(GOALS)).max(GOALS.length).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { startTemplate } = await import("./builder.server");
    return { result: await startTemplate(ctx, data.template, data.goals) };
  });

/** Служебная: сохранить правку схемы своего бота, сделанную на экране. Помощнику не нужна. */
export const saveBuilderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        draftId,
        base: z.string().max(64),
        /** Разница описаний строкой JSON: серверная функция не пропускает поля типа unknown. */
        patch: z.string().max(400_000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { editByHand } = await import("./builder.server");
    let patch: unknown = null;
    try {
      patch = JSON.parse(data.patch);
    } catch {
      // null — правка не того вида, её отклонит сама проверка.
    }
    return editByHand(ctx, data.draftId, data.base, patch);
  });

/** Составить проверочные разговоры своего бота заново по его нынешней схеме. */
export const renewChecksFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ draftId }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { renewChecks } = await import("./builder.server");
    return { result: await renewChecks(ctx, data.draftId) };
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

/** Таблицы своего бота: заявки, записи, гости, оплаты и сколько в каждой строк. */
export const builderTablesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await manager();
  const { builderTables } = await import("./builder-tables.server");
  const { adminRole } = await import("@/app/auth/guards.server");
  const { roleAllows } = await import("@/core/auth/roles");
  const { staffScope } = await import("./builder-scope.server");
  const settings = ctx.tenant.settings;
  return {
    ...(await builderTables(ctx, await staffScope(ctx))),
    views: settings.builder_views ?? {},
    staffOwn: settings.builder_staff_own === true,
    canManage: roleAllows(await adminRole(), "admin"),
  };
});

/** Отметить перевод клиента своего бота: деньги пришли или не пришли. Клиент получит ответ. */
export const confirmTransferFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ invoice: z.string().regex(/^\w{1,40}$/), came: z.boolean() }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { adminActor } = await import("@/app/auth/guards.server");
    const { confirmTransfer } = await import("./builder-tables.server");
    const { assertRefMine } = await import("./builder-rows.server");
    const { staffScope } = await import("./builder-scope.server");
    await assertRefMine(ctx, "invoices", data.invoice, await staffScope(ctx));
    return { text: await confirmTransfer(ctx, data.invoice, data.came, await adminActor()) };
  });

/** Отменить запись клиента своего бота. Клиент получит сообщение, время снова станет свободным. */
export const cancelBookingFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ booking: z.string().regex(/^\w{1,40}$/) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { adminActor } = await import("@/app/auth/guards.server");
    const { cancelBookingRow } = await import("./builder-tables.server");
    const { assertRefMine } = await import("./builder-rows.server");
    const { staffScope } = await import("./builder-scope.server");
    await assertRefMine(ctx, null, data.booking, await staffScope(ctx));
    return { text: await cancelBookingRow(ctx, data.booking, await adminActor()) };
  });

/** Открыть проверочную ссылку: черновик своего бота в настоящем Telegram, клиенты его не видят. */
export const openBuilderTestFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await manager();
  const { openTest } = await import("./builder-comfort.server");
  return openTest(ctx);
});

/** Закрыть проверочную ссылку своего бота и стереть записи пробы. */
export const closeBuilderTestFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await manager();
  const { closeTest } = await import("./builder-comfort.server");
  await closeTest(ctx);
  return { ok: true };
});

/** Служебная: описание прежней версии своего бота для сравнения на экране. Помощнику не нужна. */
export const builderVersionSpecFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ version: z.number().int().positive() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { versionSpec } = await import("./builder-comfort.server");
    return { spec: await versionSpec(ctx, data.version) };
  });

/** Своя библиотека кусков бота: шаги и ветки, сохранённые, чтобы вставлять их в других ботов. */
export const builderLibraryFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await manager();
  const { readLibrary } = await import("./builder-comfort.server");
  return { items: await readLibrary(ctx) };
});

/** Служебная: сохранить скопированный шаг или ветку в библиотеку. Помощнику не нужна. */
export const saveBuilderClipFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ title: z.string().trim().min(1).max(80), clip: z.string().max(400_000) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { saveClip } = await import("./builder-comfort.server");
    return { result: await saveClip(ctx, data.title, data.clip) };
  });

/** Удалить кусок из своей библиотеки конструктора. Собранных ботов это не меняет. */
export const deleteBuilderClipFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().min(1).max(60) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { deleteClip } = await import("./builder-comfort.server");
    await deleteClip(ctx, data.id);
    return { ok: true };
  });
