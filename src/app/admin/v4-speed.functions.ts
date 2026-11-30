import { createServerFn } from "@tanstack/react-start";

/** Скорость ответа бота за 7 дней (062): вся команда магазина, только чтение. */
export const v4ReplySpeedFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { loadV4Speed } = await import("./v4-speed.server");
  return loadV4Speed(ctx);
});
