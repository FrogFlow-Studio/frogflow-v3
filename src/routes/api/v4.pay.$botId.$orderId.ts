import { withNoStore } from "@/app/cache-policy";
import { createFileRoute } from "@tanstack/react-router";

/**
 * Страница оплаты заказа v4 со списком шлюзов магазина (116, разбор 12.9):
 * /api/v4/pay/<магазин>/<заказ>?t=<подпись>. Только магазины на v4 (laneOf).
 */
export const Route = createFileRoute("/api/v4/pay/$botId/$orderId")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        withNoStore(await handle(request, params.botId, params.orderId)),
      POST: async ({ request, params }) =>
        withNoStore(await handle(request, params.botId, params.orderId)),
    },
  },
});

async function handle(request: Request, botId: string, orderId: string): Promise<Response> {
  const { env } = await import("@/config/env");
  const { payPageResponse } = await import("@/v4/channels/pay-page");
  return payPageResponse(request, botId, orderId, {
    secret: env().SESSION_SECRET,
    shop: async (id) => {
      const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
      const { laneOf } = await import("@/core/tenant/directory");
      const tenant = await resolveTenant({ by: "id", value: id });
      if (!tenant || tenant.archived || laneOf(tenant.settings.served_by) !== "v4") return null;
      const ctx = tenantContext(tenant);
      const { tenantDb } = await import("@/core/db/client.server");
      const { postgrestV4Db } = await import("@/v4/core/db");
      const { v4PayLinker, v4GatewayReady } = await import("@/v4/channels/pay-link.server");
      return {
        db: postgrestV4Db(tenantDb(tenant.id)),
        linker: await v4PayLinker(ctx),
        ready: v4GatewayReady(ctx),
      };
    },
  });
}
