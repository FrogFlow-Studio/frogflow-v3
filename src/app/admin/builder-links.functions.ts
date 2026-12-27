import { createServerFn } from "@tanstack/react-start";
import { z } from "zod/v4";
import { CHANNEL } from "@/core/builder/channel-post";

/**
 * Связи «Своего бота» с внешним миром: кнопка на сайт, ключ для событий, календарь, запись в
 * канал. Смотрит менеджер, ключ выпускает и в канал публикует администратор.
 */
const manager = async () => (await import("@/app/auth/guards.server")).requireAdminRole("manager");
const adminLevel = async () => (await import("@/app/auth/guards.server")).requireAdminRole("admin");
const server = () => import("./builder-links.server");

/** Адреса и готовые примеры, чтобы связать своего бота с сайтом, CRM и календарём. */
export const builderLinksFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await manager();
  return (await server()).builderLinks(ctx);
});

/** Служебная: новый ключ связи своего бота. Прежний перестаёт действовать сразу. */
export const renewBuilderKeyFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await adminLevel();
  return (await server()).renewBuilderKey(ctx);
});

/** Включить или выключить своего бота в Instagram или WhatsApp вместо магазина. */
export const setBuilderChannelFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ channel: z.enum(["instagram", "whatsapp"]), on: z.boolean() }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    await (await server()).setBuilderChannel(ctx, data.channel, data.on);
  });

/** Опубликовать готовую рассылку своего бота записью в канале Telegram. */
export const postBotMailFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().regex(/^[a-z0-9]{6,20}$/),
        channel: z.string().trim().regex(CHANNEL),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    return (await server()).postBotMail(ctx, data.id, data.channel);
  });
