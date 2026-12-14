import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { lastFulfillmentStep, nextFulfillmentStep } from "@/v4/core/depth";
import {
  ordersPage,
  type OrderCursor,
  type OrderFilter,
  type PagedOrder,
} from "@/v4/core/platform";
import { shopReady } from "@/v4/screens/actions";
import { v4DbOf } from "@/v4/core/db";
import {
  sellerCancelOrder,
  sellerRecordPayment,
  sellerRefund,
  type ManualPayment,
  type ManualRefund,
  type SellerOrderOutcome,
} from "@/v4/core/money/seller-actions";

/**
 * Экран «Заказы» v4: все заказы магазина постранично (045) с фильтром и поиском по
 * номеру. Схема v4 не открыта — «не подключена», а не сбой (как «Сегодня (v4)»).
 */
export type V4OrderRow = PagedOrder & {
  nextStep: "accepted" | "working" | "ready" | "handed" | null;
};

export type V4OrdersView =
  | { state: "not_connected" }
  | { state: "no_shop" }
  | { state: "ready"; total: number; rows: V4OrderRow[]; next: OrderCursor | null };

const SCHEMA_NOT_EXPOSED = /schema must be one of|PGRST106/i;

export async function loadV4Orders(
  ctx: Pick<TenantContext, "db" | "tenant">,
  q: { filter: OrderFilter; no: number | null; after: OrderCursor | null; older?: number | null },
  db: V4Db = v4DbOf(ctx),
): Promise<V4OrdersView> {
  let ready: boolean;
  try {
    ready = await shopReady(db, ctx.tenant.id);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return { state: "not_connected" };
    throw e;
  }
  if (!ready) return { state: "no_shop" };
  const page = await ordersPage(db, ctx.tenant.id, { ...q, olderHours: q.older ?? null });
  const rows = await Promise.all(
    page.rows.map(async (r) => ({
      ...r,
      nextStep:
        r.physical && r.status !== "cancelled" && r.status !== "expired"
          ? nextFulfillmentStep(
              await lastFulfillmentStep(db, { botId: ctx.tenant.id, orderId: r.orderId }),
            )
          : null,
    })),
  );
  return { state: "ready", total: page.total, rows, next: page.next };
}

/** Бухгалтеру — без имени, адреса и телефона покупателя (как core/orders/redact в v3): деньги и номера видны. */
export function redactV4Orders(view: V4OrdersView): V4OrdersView {
  return view.state === "ready"
    ? {
        ...view,
        rows: view.rows.map((r) => ({ ...r, buyerName: null, tracking: null, delivery: null })),
      }
    : view;
}

/**
 * Действия продавца по заказу из «Заказы (v4)» (162): отмена, оплата вручную,
 * возврат. Магазин не на v4 — «нет заказа», как у шага выдачи.
 */
export async function cancelV4Order(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { orderId: string; reason: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<SellerOrderOutcome> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "order_not_found" };
  return sellerCancelOrder(db, { botId: ctx.tenant.id, ...input });
}

export async function payV4Order(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { orderId: string; amountMinor: number; key: string; note?: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<SellerOrderOutcome<ManualPayment>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "order_not_found" };
  return sellerRecordPayment(db, { botId: ctx.tenant.id, ...input });
}

export async function refundV4Order(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: {
    orderId: string;
    amountMinor: number;
    reason: string;
    key: string;
    restock: boolean;
    by: string;
  },
  db: V4Db = v4DbOf(ctx),
): Promise<SellerOrderOutcome<ManualRefund>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "order_not_found" };
  return sellerRefund(db, { botId: ctx.tenant.id, ...input });
}
