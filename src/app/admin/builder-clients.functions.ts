import { CHAT_ID } from "@/core/builder/chat-id";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod/v4";
import { MailBody, MailFilter } from "@/core/builder/mail";
import { SUPPORTED_LOCALES } from "@/core/i18n/locale";
import { Id, Media } from "@/core/builder/spec";

/**
 * Клиенты «Своего бота»: список, переписка, рассылки и отчёт. Контакты клиентов видит менеджер
 * и выше, стереть клиента и отправить рассылку может администратор.
 */
const manager = async () => (await import("@/app/auth/guards.server")).requireAdminRole("manager");
const adminLevel = async () => (await import("@/app/auth/guards.server")).requireAdminRole("admin");
const server = () => import("./builder-clients.server");
const actor = async () => (await import("@/app/auth/guards.server")).adminActor();
const login = async () => (await actor()).replace(/^admin:/, "");

/** Сотрудник «только своё» чужого клиента не откроет, не ответит ему и не поменяет. */
const onlyMine = async (ctx: TenantContext, chat: string) => {
  const { staffScope } = await import("./builder-scope.server");
  const { assertClientMine } = await import("./builder-rows.server");
  await assertClientMine(ctx, chat, await staffScope(ctx));
};

const chat = z.string().regex(CHAT_ID);
const mailId = z.string().regex(/^[a-z0-9]{6,20}$/);
const who = z.string().min(1).max(100);

/** Клиенты своего бота: поиск, отбор по метке, покупке, языку и давности. */
export const builderClientsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    MailFilter.extend({
      q: z.string().max(100).optional(),
      waiting: z.boolean().optional(),
      mine: z.boolean().optional(),
      offset: z.number().int().min(0).max(1_000_000),
    }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { offset, mine, ...query } = data;
    const { staffScope } = await import("./builder-scope.server");
    const to = mine ? await login() : ((await staffScope(ctx)) ?? undefined);
    return (await server()).builderClients(ctx, { ...query, to }, offset);
  });

/** Карточка клиента своего бота: ответы, метки, заявки и переписка. */
export const builderClientFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ chat, locale: z.string().max(5) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    await onlyMine(ctx, data.chat);
    return (await server()).builderClient(ctx, data.chat, data.locale);
  });

/** Служебная: прежние сообщения переписки с клиентом своего бота. */
export const builderChatLogFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ chat, before: z.number().int().positive() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    await onlyMine(ctx, data.chat);
    return (await server()).builderChatLog(ctx, data.chat, data.before);
  });

/** Ответить клиенту своего бота. Бот после этого молчит, пока клиента ему не вернут. */
export const replyToBotClientFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({ chat, text: z.string().trim().max(4096), media: Media.optional() })
      .refine((v) => (v.media ? v.text.length <= 1024 : v.text.length > 0))
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    await onlyMine(ctx, data.chat);
    const { chat: to, ...msg } = data;
    return { result: await (await server()).replyToClient(ctx, to, msg, await login()) };
  });

/** Вернуть клиента своего бота боту: дальше ему отвечает бот. */
export const returnBotClientFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ chat }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    await onlyMine(ctx, data.chat);
    return { text: await (await server()).returnClient(ctx, data.chat, await actor()) };
  });

/** Закрепить клиента своего бота за сотрудником, поставить метку, отписать от рассылок. */
export type BotClientChange =
  | { kind: "assign"; to: string | null }
  | { kind: "tag"; tag: string; on: boolean }
  | { kind: "mail"; on: boolean };

export const changeBotClientFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        chat,
        change: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("assign"), to: who.nullable() }),
          z.object({ kind: z.literal("tag"), tag: Id, on: z.boolean() }),
          z.object({ kind: z.literal("mail"), on: z.boolean() }),
        ]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    await onlyMine(ctx, data.chat);
    await (await server()).changeClient(ctx, data.chat, data.change);
  });

/** Стереть клиента своего бота по его просьбе: ответы, заявки, переписку. Вернуть нельзя. */
export const eraseBotClientFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ chat }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    await (await server()).eraseBotClient(ctx, data.chat);
  });

/** Рассылки своего бота с итогами: дошло, не дошло, остановили бота, нажали кнопку. */
export const builderMailsFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ before: z.number().int().positive().optional() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    return (await server()).builderMails(ctx, data.before);
  });

/** Служебная: коды ссылок, по которым приходили клиенты своего бота. */
export const builderSourcesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await manager();
  return { sources: await (await server()).builderSources(ctx) };
});

/** Сколько клиентов своего бота получит рассылка с таким отбором. */
export const mailAudienceFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => MailFilter.parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    return (await server()).audience(ctx, data);
  });

/** Сохранить черновик рассылки своего бота. Клиентам ничего не уходит. */
export const saveBotMailFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: mailId.nullable(), body: MailBody }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    return { id: await (await server()).saveBotMail(ctx, data.id, data.body, await login()) };
  });

/** Удалить черновик рассылки своего бота. */
export const removeBotMailFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: mailId }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    await (await server()).removeBotMail(ctx, data.id);
  });

/** Прислать рассылку своего бота на пробу администраторам магазина. */
export const testBotMailFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: mailId }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await manager();
    return (await server()).testBotMail(ctx, data.id);
  });

/** Отправить рассылку своего бота клиентам сейчас или в назначенное время. */
export const startBotMailFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: mailId }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    await (await server()).startBotMail(ctx, data.id);
  });

/** Остановить рассылку своего бота: кому не успели, тем не уйдёт. */
export const cancelBotMailFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: mailId }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    await (await server()).cancelBotMail(ctx, data.id);
  });

/** Деньги своего бота: сколько пришло и сколько вернули, за месяц по дням или за год по месяцам. */
export const builderMoneyFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z.object({ period: z.string().regex(/^20\d\d(-(0[1-9]|1[0-2]))?$/) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    return (await import("./builder-money.server")).moneyReport(ctx, data.period);
  });

/** Вернуть деньги клиенту своего бота. Звёзды возвращает Telegram, остальное записывается в журнал. */
export const refundBotPaymentFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        id: z.number().int().positive(),
        amount: z.number().positive().max(1e12),
        was: z.number().min(0).max(1e12),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    return (await import("./builder-money.server")).refundPayment(ctx, data, await actor());
  });

/** Путь клиентов по своему боту: сколько дошло до каждого шага, где уходят, откуда пришли. */
export const builderReportFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({
        days: z.union([z.literal(7), z.literal(30), z.literal(90)]).nullable(),
        locale: z.enum(SUPPORTED_LOCALES),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    return (await server()).builderReport(ctx, data.days, data.locale);
  });
