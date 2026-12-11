import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const operatorName = async () =>
  (await (await import("./credentials.server")).operatorCredentialsSource()).username ?? "operator";

/** Переезд на v4: магазины v3 и v4 и выключено ли переключение. Начинается с requireOperator(). */
export const v4MoveFn = createServerFn({ method: "GET" }).handler(async () => {
  await (await import("@/app/auth/guards.server")).requireOperator();
  const { MOVE_OFF } = await import("@/v4/screens/console");
  const { MOVE_SWITCH_ON } = await import("@/v4/transfer/move.server");
  const { moveShops } = await import("./v4-move.server");
  return { switchOn: MOVE_SWITCH_ON, text: MOVE_OFF, shops: await moveShops() };
});

/**
 * Подготовить переезд магазина: копия в v4, ИИ-продавец, опись, предполёт, один отчёт.
 * Флаг не пишет: магазин остаётся на v3. Повтор безопасен. Начинается с requireOperator().
 */
export const v4MovePrepareFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ botId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    await (await import("@/app/auth/guards.server")).requireOperator();
    const { prepareMoveFor } = await import("./v4-move.server");
    return prepareMoveFor(data.botId, await operatorName());
  });

/**
 * Переключить магазин на v4 или вернуть на v3. Пока `MOVE_SWITCH_ON` ложно, флаг не
 * пишется и ответ — «switch_off». Начинается с requireOperator().
 */
export const v4MoveSwitchFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ botId: z.string().uuid(), action: z.enum(["switch", "rollback"]) }).parse(d),
  )
  .handler(async ({ data }) => {
    await (await import("@/app/auth/guards.server")).requireOperator();
    const { switchMoveFor } = await import("./v4-move.server");
    return switchMoveFor(data.botId, data.action, await operatorName());
  });

/** Чтение глазами продавца. Заказ и настройки не пишет. Начинается с requireOperator(). */
export const v4LookFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ botId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    await (await import("@/app/auth/guards.server")).requireOperator();
    const by = await operatorName();
    const { lookAsSeller } = await import("@/v4/screens/console");
    const { postgrestV4Db } = await import("@/v4/core/db");
    const { serviceDb } = await import("@/core/db/client.server");
    return lookAsSeller(postgrestV4Db(serviceDb()), {
      botId: data.botId,
      by,
    });
  });
