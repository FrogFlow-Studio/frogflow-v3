import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Галочки уведомлений продавцу. Снятая галочка сообщение не пускает. */
export const v4NotifyPrefsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        receipts: z.boolean(),
        questions: z.boolean(),
        orders: z.boolean(),
        stock: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { v4DbOf } = await import("@/v4/core/db");
    const saved = (
      await v4DbOf(ctx).call("set_notify_prefs", {
        p_bot_id: ctx.tenant.id,
        p_receipts: data.receipts,
        p_questions: data.questions,
        p_orders: data.orders,
        p_stock: data.stock,
      })
    )[0]?.set_notify_prefs;
    return { ok: saved === true };
  });
