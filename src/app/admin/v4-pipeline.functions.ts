import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** «Воронка (v4)» (131): модуль crm_pipeline; просмотр — любая роль, правка — от менеджера. */
const stageSchema = z.enum(["new", "in_progress", "awaiting_payment", "paid", "won", "lost"]);

export const v4PipelineFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("crm_pipeline", undefined, { v4: true });
  const { loadV4Pipeline } = await import("./v4-pipeline.server");
  return loadV4Pipeline(ctx);
});

export const v4SaveLeadFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid().nullable(),
        rev: z.number().int().min(0).nullable(),
        name: z.string().max(120),
        contact: z.string().max(120),
        amountMinor: z.number().int().positive().max(1e13).nullable(),
        currency: z
          .string()
          .regex(/^[A-Za-z]{3}$/)
          .nullable(),
        note: z.string().max(1000).nullable(),
        owner: z.string().max(80).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("crm_pipeline", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { saveLead } = await import("@/v4/core/pipeline");
    const { v4DbOf } = await import("@/v4/core/db");
    return saveLead(v4DbOf(ctx), { botId: ctx.tenant.id, ...data, by });
  });

export const v4MoveLeadFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), rev: z.number().int().min(0), stage: stageSchema }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("crm_pipeline", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { moveLead } = await import("@/v4/core/pipeline");
    const { v4DbOf } = await import("@/v4/core/db");
    return moveLead(v4DbOf(ctx), { botId: ctx.tenant.id, ...data, by });
  });
