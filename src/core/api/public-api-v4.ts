import { attempt, type V4Db } from "@/v4/core/db";
import {
  ORDER_FILTERS,
  ordersPage,
  saveProduct,
  stocktake,
  type OrderFilter,
} from "@/v4/core/platform";
import { v4StoreRows } from "@/core/storefront/v4-catalog";

/**
 * Публичный API магазина на v4 (решение Якова 06.12: после перехода всё, что
 * добавлено через v4, работает везде). Читает схему v4:
 *
 *   GET /api/v1/products — продаваемые товары и варианты (parent_id) из v4;
 *   GET /api/v1/orders?status=all|unpaid|ship|done|closed&limit=&after= — заказы v4
 *       (id — uuid, no — номер для покупателя; страница — курсор after из next_after);
 *   PATCH /api/v1/products/<id> {"stock": 5 | null, "price": 1000, "active": true} —
 *       как в v3, ключ с правом «write» (этап 9.9). Правят те же функции, что панель:
 *       остаток — пересчёт склада (stocktake, журнал движения «api»), null — без учёта
 *       склада; цена — save_product / save_variant; «active» — только у варианта
 *       (снять с продажи и вернуть); у основного товара v4 такого переключателя нет —
 *       409 active_not_on_v4. У варианта склад общий с основным по учёту: null — 409.
 *
 *   GET /api/v1/orders/<no | uuid> — один заказ v4 в том же виде, что в списке;
 *   GET /api/v1/customers?updated_since=&limit=&after= — покупатели v4 (151): id — uuid,
 *       каналы, телефон из последнего заказа, баллы; after — id последнего в странице.
 *
 * Остальные пути — 409 not_available_on_v4 (честный отказ, а не данные v3).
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
  write?: { scope: string | null | undefined; body: () => Promise<string> },
): Promise<V4ApiAnswer> {
  if (method === "PATCH" && parts[0] === "products" && parts.length === 2) {
    // Ключ «только чтение» ничего не меняет.
    if (write?.scope !== "write") return { status: 403, body: { error: "read_only_key" } };
    return patchV4Product(db, botId, parts[1]!, await write.body());
  }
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
  if (parts[0] === "orders" && parts.length === 2) {
    // Один заказ: номер для покупателя или uuid (как в списке).
    const key = parts[1]!;
    let no: number | null = /^\d{1,12}$/.test(key) ? Number(key) : null;
    if (no === null && UUID.test(key)) {
      const { orderMoney } = await import("@/v4/core/money/money");
      no = (await orderMoney(db, botId, key.toLowerCase()))?.no ?? null;
    }
    if (no === null || no <= 0) return { status: 404, body: { error: "not_found" } };
    const page = await ordersPage(db, botId, { filter: "all", no, limit: 1 });
    const o = page.rows.find((r) => r.no === no);
    return o
      ? { status: 200, body: { order: apiOrderV4(o) } }
      : { status: 404, body: { error: "not_found" } };
  }
  if (parts[0] === "customers" && parts.length === 1) {
    const q = v4CustomerQuery(url);
    if (!q) return { status: 400, body: { error: "bad_query" } };
    const rows = await db.call("api_buyers", {
      p_bot_id: botId,
      p_since: q.since,
      p_after: q.after,
      p_limit: q.limit,
    });
    const list = (rows[0]?.api_buyers ?? []) as Record<string, unknown>[];
    return {
      status: 200,
      body: {
        customers: list.map((b) => ({
          id: String(b.id),
          name: typeof b.name === "string" ? b.name : null,
          phone: typeof b.phone === "string" ? b.phone : null,
          points: Number(b.points ?? 0),
          country: b.country ?? null,
          language: b.language ?? null,
          channels: Array.isArray(b.channels) ? b.channels : [],
          created_at: b.created_at,
          last_order_at: b.last_order_at ?? null,
        })),
        next_after: list.length === q.limit ? String(list[list.length - 1]!.id) : null,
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
        orders: page.rows.map(apiOrderV4),
        next_after: page.next ? `${page.next.at}_${page.next.id}` : null,
      },
    };
  }
  if (parts[0] === "orders" || parts[0] === "customers") return NOT_ON_V4;
  return { status: 404, body: { error: "not_found" } };
}

type OrderRow = Awaited<ReturnType<typeof ordersPage>>["rows"][number];

function apiOrderV4(o: OrderRow) {
  return {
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
  };
}

/** ?updated_since=&limit=1..100&after=<uuid> для покупателей v4. */
export function v4CustomerQuery(
  url: URL,
): { since: string | null; limit: number; after: string | null } | null {
  const sinceRaw = url.searchParams.get("updated_since");
  const since = sinceRaw ? new Date(sinceRaw) : null;
  if (since && Number.isNaN(since.getTime())) return null;
  const limit = Number(url.searchParams.get("limit") ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return null;
  const after = url.searchParams.get("after");
  if (after !== null && !UUID.test(after)) return null;
  return { since: since?.toISOString() ?? null, limit, after: after?.toLowerCase() ?? null };
}

type ApiProduct = {
  id: string;
  parent_id: string | null;
  title: string;
  variant: string | null;
  kind: "file" | "club" | "gift";
  status: string;
  price_minor: number;
  description: string | null;
  track_stock: boolean;
  physical: boolean;
  on_hand: number;
};

const bad = (error: string): V4ApiAnswer => ({ status: 400, body: { error } });

/** Разбор тела PATCH, как в v3: stock — целое 0…1 000 000 или null, price — 0…1e9, active — да/нет. */
export function parseProductPatch(
  raw: string,
):
  | { ok: true; stock?: number | null; priceMinor?: number; active?: boolean }
  | { ok: false; answer: V4ApiAnswer } {
  if (raw.length > 4096)
    return { ok: false, answer: { status: 413, body: { error: "too_large" } } };
  let body: Record<string, unknown>;
  try {
    const p = JSON.parse(raw) as unknown;
    if (!p || typeof p !== "object" || Array.isArray(p))
      return { ok: false, answer: bad("bad_json") };
    body = p as Record<string, unknown>;
  } catch {
    return { ok: false, answer: bad("bad_json") };
  }
  const out: { stock?: number | null; priceMinor?: number; active?: boolean } = {};
  if ("stock" in body) {
    const s = body.stock;
    if (s !== null && !(Number.isInteger(s) && (s as number) >= 0 && (s as number) <= 1_000_000))
      return { ok: false, answer: bad("bad_stock") };
    out.stock = s as number | null;
  }
  if ("price" in body) {
    const p = body.price;
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1e9)
      return { ok: false, answer: bad("bad_price") };
    out.priceMinor = Math.round(p * 100);
  }
  if ("active" in body) {
    if (typeof body.active !== "boolean") return { ok: false, answer: bad("bad_active") };
    out.active = body.active;
  }
  if (Object.keys(out).length === 0) return { ok: false, answer: bad("nothing_to_update") };
  return { ok: true, ...out };
}

async function readProduct(db: V4Db, botId: string, id: string): Promise<ApiProduct | null> {
  const v = (await db.call("api_product", { p_bot_id: botId, p_product_id: id }))[0]?.api_product;
  return v && typeof v === "object" ? (v as ApiProduct) : null;
}

function productAnswer(p: ApiProduct): Record<string, unknown> {
  return {
    id: p.id,
    parent_id: p.parent_id,
    name: p.title,
    price: Number(p.price_minor) / 100,
    active: p.status === "active",
    stock: p.track_stock ? Number(p.on_hand) : null,
  };
}

async function patchV4Product(
  db: V4Db,
  botId: string,
  id: string,
  raw: string,
): Promise<V4ApiAnswer> {
  if (!UUID.test(id)) return { status: 404, body: { error: "not_found" } };
  const patch = parseProductPatch(raw);
  if (!patch.ok) return patch.answer;
  const p = await readProduct(db, botId, id);
  if (!p) return { status: 404, body: { error: "not_found" } };
  const variant = p.parent_id !== null;
  // Сначала всё, что можно отказать, — чтобы не применить половину.
  if (patch.active !== undefined && !variant)
    return { status: 409, body: { error: "active_not_on_v4" } };
  if (patch.stock === null && variant)
    return { status: 409, body: { error: "variant_stock_follows_parent" } };
  if (patch.priceMinor !== undefined && p.kind === "gift" && patch.priceMinor === 0)
    return bad("bad_price");
  if (patch.stock != null && p.kind === "gift") return bad("bad_stock");

  const fail = (code: string): V4ApiAnswer =>
    code === "product_not_found"
      ? { status: 404, body: { error: "not_found" } }
      : { status: 409, body: { error: code } };
  const ref = `api:${crypto.randomUUID()}`;
  if (!variant && (patch.priceMinor !== undefined || patch.stock !== undefined)) {
    const track = patch.stock === undefined ? p.track_stock : patch.stock !== null;
    if (patch.priceMinor !== undefined || track !== p.track_stock) {
      const r = await saveProduct(db, {
        botId,
        productId: p.id,
        title: p.title,
        kind: p.kind,
        priceMinor: patch.priceMinor ?? Number(p.price_minor),
        description: p.description,
        trackStock: track,
        physical: p.physical,
      });
      if (!r.ok) return fail(r.code);
    }
  }
  if (variant && patch.priceMinor !== undefined) {
    const r = await attempt(() =>
      db.call("save_variant", {
        p_bot_id: botId,
        p_parent_id: p.parent_id,
        p_label: p.variant ?? "",
        p_price_minor: patch.priceMinor,
        p_variant_id: p.id,
      }),
    );
    if (!r.ok) return fail(r.code);
  }
  if (patch.stock != null) {
    const r = await stocktake(db, {
      botId,
      productId: p.id,
      target: patch.stock,
      externalRef: ref,
      by: "api",
    });
    if (!r.ok) return fail(r.code);
  }
  if (variant && patch.active !== undefined) {
    await db.call("set_variant_active", {
      p_bot_id: botId,
      p_variant_id: p.id,
      p_active: patch.active,
    });
  }
  const after = await readProduct(db, botId, id);
  return after
    ? { status: 200, body: { product: productAnswer(after) } }
    : { status: 404, body: { error: "not_found" } };
}
