import { createServerFn } from "@tanstack/react-start";

/** Мастер «первые 7 дней» (071): шаги до первой продажи; видит вся команда. */
export const v4FirstWeekFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { loadV4FirstWeek } = await import("./v4-first-week.server");
  return loadV4FirstWeek(ctx);
});
