import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * «Почему не купили» (070): последний отчёт видит вся команда; разбор недели
 * тратит баланс ИИ магазина — только админ.
 */
export const v4LostReportFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { loadV4LostReport } = await import("./v4-lost.server");
  return loadV4LostReport(ctx);
});

export const v4LostReasonsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ lang: z.enum(["ru", "kk", "en", "uz"]) }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("admin", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { runV4LostReasons } = await import("./v4-lost.server");
    return runV4LostReasons(ctx, { lang: data.lang, by });
  });
