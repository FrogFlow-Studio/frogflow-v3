import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Переезд на v4 выключен. Флаг не пишет. Начинается с requireOperator(). */
export const v4MoveFn = createServerFn({ method: "GET" }).handler(async () => {
  await (await import("@/app/auth/guards.server")).requireOperator();
  const { MOVE_OFF } = await import("@/v4/screens/console");
  return { transfer: "off" as const, text: MOVE_OFF };
});

/** Чтение глазами продавца. Заказ и настройки не пишет. Начинается с requireOperator(). */
export const v4LookFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ botId: z.string().uuid(), servedBy: z.string() }).parse(d))
  .handler(async ({ data }) => {
    await (await import("@/app/auth/guards.server")).requireOperator();
    const by =
      (await (await import("./credentials.server")).operatorCredentialsSource()).username ??
      "operator";
    const { lookAsSeller } = await import("@/v4/screens/console");
    const { postgrestV4Db } = await import("@/v4/core/db");
    const { serviceDb } = await import("@/core/db/client.server");
    return lookAsSeller(postgrestV4Db(serviceDb() as unknown as import("@/v4/core/db").RpcClient), {
      botId: data.botId,
      by,
      servedBy: data.servedBy,
    });
  });
