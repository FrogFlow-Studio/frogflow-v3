import { createServerFn } from "@tanstack/react-start";
import { z } from "zod/v4";

/**
 * Строки таблиц «Своего бота»: поиск, правка, загрузка из Excel. Контакты клиентов видит менеджер
 * и выше; сотрудник, которому открыто только своё, видит и меняет только своё.
 */
const manager = async () => (await import("@/app/auth/guards.server")).requireAdminRole("manager");
const adminLevel = async () => (await import("@/app/auth/guards.server")).requireAdminRole("admin");
const server = () => import("./builder-rows.server");
const scope = async (ctx: Awaited<ReturnType<typeof manager>>) =>
  (await import("./builder-scope.server")).staffScope(ctx);
const login = async () =>
  (await (await import("@/app/auth/guards.server")).adminActor()).replace(/^admin:/, "");

const name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const rowId = z.number().int().positive();
const cells = z.record(name, z.string().max(4000));
/** Один ключ на одну открытую форму: повтор запроса второй строки не заведёт. */
const once = z.string().regex(/^p[a-z0-9]{8,24}$/);
const Filter = z.object({
  q: z.string().max(100).optional(),
  where: z.record(name, z.string().regex(/^[\w-]{0,60}$/)).optional(),
  sort: z.object({ column: name, desc: z.boolean() }).optional(),
});
const View = Filter.extend({ title: z.string().trim().min(1).max(40), board: z.boolean() });

/** Строки одной таблицы своего бота: поиск, отбор по статусу и порядок. */
export const builderRowsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    Filter.extend({ table: name, offset: z.number().int().min(0).max(1_000_000).optional() }).parse(
      d,
    ),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    return (await server()).builderRows(ctx, data, await scope(ctx));
  });

/** Розыгрыш: выбрать случайного победителя из строк таблицы своего бота. */
export const drawBotRowFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => Filter.extend({ table: name, skip: z.array(rowId).max(200) }).parse(d))
  .handler(async ({ data: { skip, ...query } }) => {
    const ctx = await manager();
    return (await server()).drawRow(ctx, query, skip, await scope(ctx));
  });

/** Поменять строку таблицы своего бота. О новом статусе клиенту пишет бот. */
export const saveBotRowFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ table: name, id: rowId, set: cells }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const m = await server();
    return { result: await m.editRow(ctx, data.table, data.id, data.set, await scope(ctx)) };
  });

/** Завести строку в таблице своего бота руками: клиент позвонил или пришёл сам. */
export const addBotRowFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ table: name, key: once, set: cells }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const m = await server();
    return { added: await m.addBotRow(ctx, data.table, data.key, data.set, await login()) };
  });

/** Убрать строку из таблицы своего бота. */
export const dropBotRowFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ table: name, id: rowId }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    await (await server()).dropBotRow(ctx, data.table, data.id, await scope(ctx));
  });

/** Служебная: файл Excel в текст, чтобы показать строки до загрузки. */
export const readBotSheetFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ xlsx: z.string().min(1).max(4_000_000) }).parse(d))
  .handler(async ({ data }) => {
    await manager();
    const { xlsxToCsv } = await import("@/core/catalog/xlsx.server");
    return { csv: xlsxToCsv(Buffer.from(data.xlsx, "base64")) };
  });

/** Служебная: загрузить в таблицу своего бота строки из файла. Строки с ошибками пропускаются. */
export const importBotRowsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ table: name, key: once, csv: z.string().min(1).max(4_000_000) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    return (await server()).importRows(ctx, data.table, data.key, data.csv, await login());
  });

/** Служебная: строки связанной таблицы своего бота для выбора в клетке. */
export const botRefChoicesFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ table: name, q: z.string().max(100) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    // Таблица клиентов целиком сотруднику «только своё» не видна и в подсказках.
    return {
      choices: await (await server()).refChoices(ctx, data.table, data.q, await scope(ctx)),
    };
  });

/** Служебная: сохранённые виды таблицы своего бота (отбор, порядок, доска). */
export const saveBotViewsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ table: name, views: z.array(View).max(12) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { patchTenantSettings } = await import("@/core/tenant/resolve.server");
    await patchTenantSettings(ctx.tenant.id, { builder_views: { [data.table]: data.views } });
  });

/** Показывать ли сотруднику своего бота только закреплённых за ним клиентов и их заявки. */
export const setStaffOwnFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ on: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { patchTenantSettings } = await import("@/core/tenant/resolve.server");
    await patchTenantSettings(ctx.tenant.id, { builder_staff_own: data.on });
  });
