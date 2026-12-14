import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PROOF_CHECKER_MAX } from "@/v4/core/proof-eta";

/**
 * «Чек получен — кто проверит» (171), как v3 delivery.proof_eta.
 * Смотрит вся команда, меняет менеджер и выше.
 */
export const v4ProofEtaFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { proofEta } = await import("@/v4/core/proof-eta");
  const { v4DbOf } = await import("@/v4/core/db");
  return proofEta(v4DbOf(ctx), ctx.tenant.id);
});

export const v4SetProofEtaFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        on: z.boolean(),
        checker: z
          .string()
          .max(PROOF_CHECKER_MAX + 40)
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { setProofEta } = await import("@/v4/core/proof-eta");
    const { v4DbOf } = await import("@/v4/core/db");
    return { ok: await setProofEta(v4DbOf(ctx), { botId: ctx.tenant.id, ...data }) };
  });
