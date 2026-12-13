import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** «Похожие материалы» v4 (145): модуль winback; просмотр — любая роль, правка — от менеджера. */
export const v4SimilarFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("winback", undefined, { v4: true });
  const { similarMaterials } = await import("@/v4/core/similar");
  const { v4DbOf } = await import("@/v4/core/db");
  return similarMaterials(v4DbOf(ctx), ctx.tenant.id);
});

export const v4SaveSimilarFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        enabled: z.boolean(),
        days: z.number().int().min(1).max(60),
        text: z.string().min(1).max(1000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("winback", "manager", { v4: true });
    const { setSimilarMaterials } = await import("@/v4/core/similar");
    const { v4DbOf } = await import("@/v4/core/db");
    return setSimilarMaterials(v4DbOf(ctx), ctx.tenant.id, data);
  });
