import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Карточка клиента v4 на странице клиента. Читает served_by, не записывает.
 * Оплату не ставит. Начинается с requireOperator().
 */
export const v4ClientCardFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ botId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    await (await import("@/app/auth/guards.server")).requireOperator();
    const { v4ClientCardText } = await import("./v4-assistant.server");
    return { text: await v4ClientCardText(data.botId) };
  });
