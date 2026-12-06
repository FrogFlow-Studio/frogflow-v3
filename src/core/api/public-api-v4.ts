import type { V4Db } from "@/v4/core/db";
import { ORDER_FILTERS, ordersPage, type OrderFilter } from "@/v4/core/platform";
import { v4StoreRows } from "@/core/storefront/v4-catalog";

/**
 * Публичный API магазина на v4 (решение Якова 06.12: после перехода всё, что
 * добавлено через v4, работает везде). Читает схему v4:
 *
 *   GET /api/v1/products — продаваемые товары и варианты (parent_id) из v4;
 *   GET /api/v1/orders?status=all|unpaid|ship|done|closed&limit=&after= — заказы v4
 *       (id — uuid, no — номер для покупателя; страница — курсор after из next_after).
 *
 * Покупатели, один заказ и PATCH товара у магазина v4 пока не отдаются: ответ
 * 409 not_available_on_v4 (честный отказ, а не данные v3, которые уже не живые).
 */
export type V4ApiAnswer = { status: number; body: unknown };

const NOT_ON_V4: V4ApiAnswer = { status: 409, body: { error: "not_available_on_v4" } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function v4OrderQuery(url: URL): {
  filter: OrderFilter;
  limit: number;
  after: { at: string; id: string } | null;
} | null {
  const status = url.searchParams.get("status") ?? "all";
  if (!(ORDER_FILTERS as readonly string[]).includes(status)) return null;
  const rawLimit = url.searchParams.get("limit");
  const limit = rawLimit === null ? 50 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return null;
  const rawAfter = url.searchParams.get("after");
  if (!rawAfter) return { filter: status as OrderFilter, limit, after: null };
  const cut = rawAfter.lastIndexOf("_");
  const at = rawAfter.slice(0, cut);
  const id = rawAfter.slice(cut + 1);
  if (cut <= 0 || !UUID.test(id) || Number.isNaN(Date.parse(at))) return null;
  return { filter: status as OrderFilter, limit, after: { at, id } };
}

export async function handleV4Api(
  db: V4Db,
  botId: string,
  method: string,
  parts: string[],
  url: URL,
): Promise<V4ApiAnswer> {
  if (method !== "GET") return NOT_ON_V4;
  if (parts[0] === "products" && parts.length === 1) {
    const rows = await v4StoreRows(db, botId);
    return {
      status: 200,
      body: {
        products: rows.map((r) => ({
          id: r.id,
          parent_id: r.parentId,
          name: r.title,
          variant: r.variantLabel,
          price: Math.round(r.priceMinor) / 100,
          currency: r.currency,
          active: true,
          stock: r.trackStock ? r.onHand : null,
          kind: r.physical ? "physical" : r.kind === "club" ? "subscription" : "digital",
          description: r.description || null,
        })),
      },
    };
  }
  if (parts[0] === "orders" && parts.length === 1) {
    const q = v4OrderQuery(url);
    if (!q) return { status: 400, body: { error: "bad_query" } };
    const page = await ordersPage(db, botId, q);
    return {
      status: 200,
      body: {
        orders: page.rows.map((o) => ({
          id: o.orderId,
          no: o.no,
          status: o.status,
          money_state: o.moneyState,
          currency: o.currency,
          total: o.totalMinor / 100,
          paid: o.paidMinor / 100,
          due: o.dueMinor / 100,
          created_at: o.createdAt,
          items: o.items,
          tracking: o.tracking,
        })),
        next_after: page.next ? `${page.next.at}_${page.next.id}` : null,
      },
    };
  }
  if (parts[0] === "orders" || parts[0] === "customers") return NOT_ON_V4;
  return { status: 404, body: { error: "not_found" } };
}
