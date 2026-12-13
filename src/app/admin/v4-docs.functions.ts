import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Счёт и акт для покупателя-организации (136, этап 10.5). Деньги: видит и
 * правит бухгалтер, наблюдатель только смотрит (requireAdminFinance).
 */
const lang = z.enum(["ru", "kk", "en", "uz"]);

export const v4OrderLegalFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ orderId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { ctx } = await (
      await import("@/app/auth/guards.server")
    ).requireAdminFinance({ v4: true });
    const { v4OrderLegal } = await import("./v4-docs.server");
    return v4OrderLegal(ctx, data.orderId);
  });

export const v4SaveOrderLegalFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        orderId: z.string().uuid(),
        company: z.string().trim().min(1).max(300),
        taxId: z.string().trim().max(32),
        address: z.string().trim().max(500),
        rev: z.number().int().positive().nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const { ctx } = await guards.requireAdminFinance({ edit: true, v4: true });
    const by = await guards.adminActor({ v4: true });
    const { saveV4OrderLegal } = await import("./v4-docs.server");
    return saveV4OrderLegal(ctx, { ...data, by });
  });

export const v4OrderDocFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z.object({ orderId: z.string().uuid(), kind: z.enum(["invoice", "act"]), lang }).parse(d),
  )
  .handler(async ({ data }) => {
    const { ctx } = await (
      await import("@/app/auth/guards.server")
    ).requireAdminFinance({ v4: true });
    const { v4OrderDocPdf } = await import("./v4-docs.server");
    return v4OrderDocPdf(ctx, data);
  });
