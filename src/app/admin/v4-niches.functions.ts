import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Пример ниши. Консультант без продаж не публикует. Покупатель пример не видит, пока он выключен. */
export const v4PublishExampleFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ niche: z.enum(["courses", "study", "beauty", "3d"]) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { sellsNow } = await import("@/core/tenant/sells.server");
    const { publishNiche } = await import("@/v4/seller/niches");
    return publishNiche({ sells: await sellsNow(ctx), niche: data.niche });
  });
