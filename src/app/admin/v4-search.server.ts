import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { v4DbOf } from "./v4-today.server";

/**
 * Поиск панели v4 (Ctrl+K без модели): заказ по номеру, заказы по имени покупателя,
 * товары, покупатели по имени или контакту — одна функция базы `panel_search` (055).
 * «Есть ещё» по каждому виду ведёт в раздел. Схема не открыта — «не подключена».
 */
export type V4SearchResult =
  | { state: "not_connected" }
  | {
      state: "ready";
      orders: {
        orderId: string;
        no: number;
        buyerName: string | null;
        totalMinor: number;
        currency: string;
      }[];
      ordersMore: boolean;
      products: { id: string; title: string; priceMinor: number }[];
      productsMore: boolean;
      buyers: { id: string; name: string | null; contacts: string | null }[];
      buyersMore: boolean;
    };

const SCHEMA = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;
const n = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const s = (v: unknown) => (typeof v === "string" ? v : null);

export async function searchV4Panel(
  ctx: Pick<TenantContext, "db" | "tenant">,
  q: string,
  db: V4Db = v4DbOf(ctx),
): Promise<V4SearchResult> {
  let raw: Record<string, unknown>;
  try {
    const rows = await db.call("panel_search", { p_bot_id: ctx.tenant.id, p_q: q, p_limit: 5 });
    raw = (rows[0]?.panel_search ?? {}) as Record<string, unknown>;
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message)) return { state: "not_connected" };
    throw e;
  }
  const list = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as Record<string, unknown>[]) : []);
  return {
    state: "ready",
    orders: list("orders").map((o) => ({
      orderId: String(o.order_id),
      no: n(o.no),
      buyerName: s(o.buyer_name),
      totalMinor: n(o.total_minor),
      currency: String(o.currency),
    })),
    ordersMore: raw.orders_more === true,
    products: list("products").map((p) => ({
      id: String(p.id),
      title: String(p.title),
      priceMinor: n(p.price_minor),
    })),
    productsMore: raw.products_more === true,
    buyers: list("buyers").map((b) => ({
      id: String(b.id),
      name: s(b.name),
      contacts: s(b.contacts),
    })),
    buyersMore: raw.buyers_more === true,
  };
}
