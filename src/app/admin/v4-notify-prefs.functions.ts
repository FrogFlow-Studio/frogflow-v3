import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const KINDS = ["receipts", "questions", "orders", "stock"] as const;

/**
 * Галочки уведомлений магазина v4 сейчас: та же функция базы (notify_allowed),
 * что решает, пускать ли сообщение продавцу. Видят все роли, кроме бухгалтера.
 */
export const v4NotifyPrefsReadFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminRole("viewer", { v4: true });
  const { v4DbOf } = await import("@/v4/core/db");
  const { serverFailure } = await import("@/lib/server-failure");
  const db = v4DbOf(ctx);
  const out: Record<(typeof KINDS)[number], boolean> = {
    receipts: true,
    questions: true,
    orders: true,
    stock: true,
  };
  for (const k of KINDS) {
    const v = (await db.call("notify_allowed", { p_bot_id: ctx.tenant.id, p_kind: k }))[0]
      ?.notify_allowed;
    if (typeof v !== "boolean") throw serverFailure("v4.notify_allowed: пустой ответ");
    out[k] = v;
  }
  return out;
});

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
