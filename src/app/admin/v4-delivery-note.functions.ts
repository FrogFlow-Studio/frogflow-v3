import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { DELIVERY_NOTE_MAX } from "@/v4/core/delivery-note";

/**
 * Приписка продавца к сообщению о выдаче (168), как v3 delivery_email_note:
 * последним абзацем в Instagram и WhatsApp. Смотрит вся команда, меняет менеджер и выше.
 */
export const v4DeliveryNoteFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { deliveryNote } = await import("@/v4/core/delivery-note");
  const { v4DbOf } = await import("@/v4/core/db");
  return { note: await deliveryNote(v4DbOf(ctx), ctx.tenant.id) };
});

export const v4SetDeliveryNoteFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        note: z
          .string()
          .max(DELIVERY_NOTE_MAX + 200)
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { setDeliveryNote } = await import("@/v4/core/delivery-note");
    const { v4DbOf } = await import("@/v4/core/db");
    return { ok: await setDeliveryNote(v4DbOf(ctx), { botId: ctx.tenant.id, note: data.note }) };
  });
