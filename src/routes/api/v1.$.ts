import { serverFailure } from "@/lib/server-failure";
import { createFileRoute } from "@tanstack/react-router";
import { pageAll } from "@/core/db/page";

/**
 * Публичный API магазина (core/api/public-api, модуль public_api):
 *
 *   GET   /api/v1/orders?status=&updated_since=&limit=&before_id=
 *   GET   /api/v1/orders/<id>
 *   GET   /api/v1/products
 *   GET   /api/v1/customers?updated_since=&limit=&after=
 *   PATCH /api/v1/products/<id>   {"stock": 5 | null, "price": 1000, "active": true}
 *                                 (только ключ с правом «write»; «read» — 403;
 *                                 у магазина v4 — те же поля, см. public-api-v4)
 *
 * Ключ — `Authorization: Bearer ffk_<bot_id>_<секрет>`, магазин берётся из
 * ключа. Магазин на v4 — данные v4 (core/api/public-api-v4). Клиент прежней
 * платформы (ни v2, ни v4) и выключенный модуль — 404,
 * неверный ключ — 401, больше 120 запросов в минуту — 429.
 */
export const Route = createFileRoute("/api/v1/$")({
  server: {
    handlers: {
      GET: ({ request, params }) => handle(request, params._splat ?? ""),
      PATCH: ({ request, params }) => handle(request, params._splat ?? ""),
    },
  },
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
const fail = (status: number, error: string) => json({ error }, status);

const PRODUCT_COLUMNS =
  "id, name, price, currency, is_active, stock_quantity, fulfillment_kind, category_id, category_ids, sort_order, description";

async function handle(request: Request, path: string): Promise<Response> {
  const api = await import("@/core/api/public-api");
  const auth = request.headers.get("authorization") ?? "";
  const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1] ?? request.headers.get("x-api-key");
  const key = api.splitApiToken(token);
  if (!key) return fail(401, "unauthorized");
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const tenant = await resolveTenant({ by: "id", value: key.botId });
  // Магазин прежней платформы для v2 невидим (servedByV2); без модуля API нет.
  const servedBy = tenant?.settings.served_by;
  if (
    !tenant ||
    tenant.archived ||
    (servedBy !== "v2" && servedBy !== "v4") ||
    !tenant.modules.public_api
  )
    return fail(404, "not_found");
  const ctx = tenantContext(tenant);
  const meta = await api.loadApiKeyMeta(ctx);
  if (!api.secretMatches(key.secret, meta)) return fail(401, "unauthorized");
  const { takeShared } = await import("@/core/storefront/rate-limit");
  if (!(await takeShared(ctx, "api", "key", { limit: 120, windowMs: 60_000 })))
    return fail(429, "rate_limited");
  // Ключ в деле: отметка «последнее использование» (не чаще раза в минуту).
  await api.recordApiKeyUse(ctx, api.apiCaller(request));

  const parts = path.split("/").filter(Boolean);
  const method = request.method.toUpperCase();
  if (servedBy === "v4") {
    // Магазин на v4: данные — из схемы v4 (core/api/public-api-v4, решение 06.12).
    try {
      const [{ handleV4Api }, { postgrestV4Db }] = await Promise.all([
        import("@/core/api/public-api-v4"),
        import("@/v4/core/db"),
      ]);
      const db = postgrestV4Db(ctx.db);
      const r = await handleV4Api(db, ctx.tenant.id, method, parts, new URL(request.url), {
        scope: meta?.scope,
        body: () => request.text(),
      });
      return json(r.body, r.status);
    } catch (e) {
      console.error(`[api:${ctx.tenant.id}] v4 ${method} /${path}`, e);
      return fail(500, "internal_error");
    }
  }
  try {
    if (parts[0] === "orders" && method === "GET") {
      if (parts.length === 1) return await listOrders(ctx, new URL(request.url));
      const id = Number(parts[1]);
      if (parts.length !== 2 || !Number.isInteger(id) || id <= 0) return fail(404, "not_found");
      const { getOrder } = await import("@/core/orders/orders");
      const order = await getOrder(ctx, id);
      // Роль арендатора и так видит только свой магазин; сверка — второй замок.
      return order && order.bot_id === ctx.tenant.id
        ? json({ order: api.apiOrder(order) })
        : fail(404, "not_found");
    }
    if (parts[0] === "products" && parts.length === 1 && method === "GET") {
      const data = await pageAll(
        (from, to) =>
          ctx.db
            .from("products")
            .select(PRODUCT_COLUMNS)
            .eq("bot_id", ctx.tenant.id)
            .order("sort_order")
            .order("id")
            .range(from, to),
        "Публичный API: товары",
      );
      return json({ products: data.map((p) => api.apiProduct(p)) });
    }
    if (parts[0] === "customers" && parts.length === 1 && method === "GET")
      return await listCustomers(ctx, new URL(request.url));
    if (parts[0] === "products" && parts.length === 2 && method === "PATCH") {
      // Ключ «только чтение» ничего не меняет.
      if (meta?.scope !== "write") return fail(403, "read_only_key");
      return await patchProduct(ctx, parts[1]!, request);
    }
    return fail(404, "not_found");
  } catch (e) {
    console.error(`[api:${ctx.tenant.id}] ${method} /${path}`, e);
    return fail(500, "internal_error");
  }
}

async function listOrders(
  ctx: import("@/core/tenant/resolve.server").TenantContext,
  url: URL,
): Promise<Response> {
  const api = await import("@/core/api/public-api");
  const q = api.orderListQuery(url);
  if (!q) return fail(400, "bad_query");
  let query = ctx.db.from("orders").select("*, order_items(*)").eq("bot_id", ctx.tenant.id);
  if (q.status) query = query.eq("status", q.status);
  if (q.since) query = query.gte("updated_at", q.since);
  if (q.before) query = query.lt("id", q.before);
  const { data, error } = await query.order("id", { ascending: false }).limit(q.limit);
  if (error) throw serverFailure(error.message);
  const orders = (data ?? []) as unknown as import("@/core/orders/orders").OrderWithItems[];
  return json({
    orders: orders.map(api.apiOrder),
    // Следующая страница: before_id = id последнего заказа в ответе.
    next_before_id: orders.length === q.limit ? orders[orders.length - 1]!.id : null,
  });
}

/**
 * Покупатели магазина, только чтение. Порядок — по ключу покупателя (он
 * уникален в магазине), курсор `after` = последний ключ страницы: страницы не
 * теряют и не повторяют строки, даже если покупатели меняются между запросами.
 * Для обмена «что изменилось» берите `updated_since` и листайте страницы.
 */
async function listCustomers(
  ctx: import("@/core/tenant/resolve.server").TenantContext,
  url: URL,
): Promise<Response> {
  const api = await import("@/core/api/public-api");
  const q = api.customerListQuery(url);
  if (!q) return fail(400, "bad_query");
  // Роль арендатора и так видит только свой магазин; фильтр — второй замок.
  let query = ctx.db.from("bot_users").select(api.CUSTOMER_COLUMNS).eq("bot_id", ctx.tenant.id);
  if (q.since) query = query.gte("updated_at", q.since);
  if (q.after) query = query.gt("user_key", q.after);
  const { data, error } = await query.order("user_key", { ascending: true }).limit(q.limit);
  if (error) throw serverFailure(`API: покупатели: ${error.message}`);
  const rows = (data ?? []) as unknown as import("@/core/api/public-api").ApiCustomerRow[];
  return json({
    customers: rows.map(api.apiCustomer),
    // Следующая страница: after = id последнего покупателя в ответе.
    next_after: rows.length === q.limit ? rows[rows.length - 1]!.user_key : null,
  });
}

async function patchProduct(
  ctx: import("@/core/tenant/resolve.server").TenantContext,
  id: string,
  request: Request,
): Promise<Response> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(404, "not_found");
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return fail(413, "too_large");
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return fail(400, "bad_json");
  }
  const patch: { stock_quantity?: number | null; price?: number; is_active?: boolean } = {};
  if ("stock" in body) {
    const s = body.stock;
    if (s !== null && !(Number.isInteger(s) && (s as number) >= 0 && (s as number) <= 1_000_000))
      return fail(400, "bad_stock");
    patch.stock_quantity = s as number | null;
  }
  if ("price" in body) {
    const p = body.price;
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1e9)
      return fail(400, "bad_price");
    patch.price = Math.round(p * 100) / 100;
  }
  if ("active" in body) {
    if (typeof body.active !== "boolean") return fail(400, "bad_active");
    patch.is_active = body.active;
  }
  if (Object.keys(patch).length === 0) return fail(400, "nothing_to_update");
  const { data: before, error: beforeError } = await ctx.db
    .from("products")
    .select("is_active, stock_quantity, name")
    .eq("bot_id", ctx.tenant.id)
    .eq("id", id)
    .maybeSingle();
  if (beforeError) throw serverFailure(`API: ${beforeError.message}`);
  if (!before) return fail(404, "not_found");
  const { data, error } = await ctx.db
    .from("products")
    .update(patch)
    .eq("bot_id", ctx.tenant.id)
    .eq("id", id)
    .select(PRODUCT_COLUMNS)
    .maybeSingle();
  if (error) throw serverFailure(`API: ${error.message}`);
  if (!data) return fail(404, "not_found");
  if ("stock_quantity" in patch) {
    const { recordStockChange } = await import("@/core/catalog/stock-history");
    await recordStockChange(
      ctx,
      { productId: id, from: before.stock_quantity, to: data.stock_quantity },
      { reason: "api", actor: "api" },
    );
  }
  // Товар вернулся в продажу — лист ожидания получает сообщение, как из админки.
  if (ctx.tenant.modules.waitlist) {
    const { backInStock } = await import("@/core/waitlist/waitlist");
    if (backInStock(before, data)) {
      const { notifyBackInStock } = await import("@/app/waitlist/notify.server");
      await notifyBackInStock(ctx, { id, name: data.name }).catch((e) =>
        console.error(`[api:${ctx.tenant.id}] лист ожидания ${id}`, e),
      );
    }
  }
  const { apiProduct } = await import("@/core/api/public-api");
  return json({ product: apiProduct(data) });
}
