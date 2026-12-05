import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { profitByCurrency } from "@/v4/seller/milestone";
import { v4DbOf } from "./v4-today.server";

/** Прибыль по валютам. Вход requireAdmin: бухгалтер открывает ту же цифру на сверке дня. */
export const v4ProfitFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  return profitByCurrency(v4DbOf(ctx), ctx.tenant.id);
});

const id = z.string().uuid();

export const v4DealsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const rows = await v4DbOf(ctx).call("list_deals", { p_bot_id: ctx.tenant.id });
  return rows[0]?.list_deals ?? [];
});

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

export const v4SaveBundleFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        title: z.string().min(1).max(120),
        priceMinor: z.number().int().nonnegative(),
        discountMinor: z.number().int().nonnegative(),
        currency: z.string().regex(/^[A-Z]{3}$/),
        items: z.array(z.object({ productId: id, qty: z.number().int().positive() })).min(1),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const rows = await v4DbOf(ctx).call("save_bundle", {
      p_bot_id: ctx.tenant.id,
      p_title: data.title,
      p_price_minor: data.priceMinor,
      p_discount_minor: data.discountMinor,
      p_currency: data.currency,
      p_items: data.items.map((i) => ({ product_id: i.productId, qty: i.qty })),
    });
    return { id: String(rows[0]?.save_bundle) };
  });

export const v4OpenDealFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ buyerId: id, productId: id }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const rows = await v4DbOf(ctx).call("open_deal", {
      p_bot_id: ctx.tenant.id,
      p_buyer_id: data.buyerId,
      p_product_id: data.productId,
    });
    return { id: String(rows[0]?.open_deal) };
  });

export const v4MoveDealFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ dealId: id, step: z.string().min(1).max(40) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const rows = await v4DbOf(ctx).call("move_deal", {
      p_bot_id: ctx.tenant.id,
      p_deal_id: data.dealId,
      p_step: data.step,
    });
    return { step: rows[0]?.move_deal ?? null };
  });

export const v4DrawRaffleFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ raffleId: id }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const rows = await v4DbOf(ctx).call("draw_raffle", {
      p_bot_id: ctx.tenant.id,
      p_raffle_id: data.raffleId,
    });
    const winner = rows[0]?.draw_raffle;
    return { winnerId: typeof winner === "string" ? winner : null };
  });
