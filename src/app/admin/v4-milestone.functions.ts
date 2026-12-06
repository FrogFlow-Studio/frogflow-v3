import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { attempt, v4DbOf } from "@/v4/core/db";

const id = z.string().uuid();

export const v4BlockBuyerFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ buyerId: id, reason: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => {
    const { requireAdminRole, adminActor } = await import("@/app/auth/guards.server");
    const ctx = await requireAdminRole("manager", { v4: true });
    await v4DbOf(ctx).call("block_buyer", {
      p_bot_id: ctx.tenant.id,
      p_buyer_id: data.buyerId,
      p_reason: data.reason,
      p_by: await adminActor({ v4: true }),
    });
    return { ok: true as const };
  });

export const v4UnblockBuyerFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ buyerId: id }).parse(d))
  .handler(async ({ data }) => {
    const { requireAdminRole, adminActor } = await import("@/app/auth/guards.server");
    const ctx = await requireAdminRole("manager", { v4: true });
    await v4DbOf(ctx).call("unblock_buyer", {
      p_bot_id: ctx.tenant.id,
      p_buyer_id: data.buyerId,
      p_by: await adminActor({ v4: true }),
    });
    return { ok: true as const };
  });

/**
 * Обезличить покупателя по его просьбе (разбор 20.11): имя, почта, его тексты и
 * адрес доставки стираются, суммы и номера заказов остаются. Не откатывается,
 * поэтому только владелец или администратор. При открытом заказе — отказ.
 */
export const v4ForgetBuyerFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ buyerId: id }).parse(d))
  .handler(async ({ data }) => {
    const { requireAdminRole, adminActor } = await import("@/app/auth/guards.server");
    const ctx = await requireAdminRole("admin", { v4: true });
    const by = await adminActor({ v4: true });
    const r = await attempt(() =>
      v4DbOf(ctx).call("forget_buyer", {
        p_bot_id: ctx.tenant.id,
        p_buyer_id: data.buyerId,
        p_by: by,
      }),
    );
    return r.ok ? { ok: true as const } : { ok: false as const, code: r.code };
  });
