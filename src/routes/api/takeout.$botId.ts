import { createFileRoute } from "@tanstack/react-router";

/**
 * «Забрать мои данные»: архив магазина по подписанной ссылке на 24 часа
 * (core/export/takeout). Ссылку выдаёт владелец в админке; здесь сессии нет,
 * доступ даёт подпись. Только клиенты v2 и v4 (servedHere) и не архивные;
 * у магазина v4 в архиве ещё и v4/orders.csv, v4/buyers.csv.
 */
export const Route = createFileRoute("/api/takeout/$botId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const botId = params.botId;
        if (!/^[0-9a-f-]{36}$/i.test(botId)) return new Response("not found", { status: 404 });
        const { env } = await import("@/config/env");
        const { checkTakeout, takeoutZip } = await import("@/core/export/takeout");
        const q = new URL(request.url).searchParams;
        const check = checkTakeout(env().SESSION_SECRET, botId, q.get("e"), q.get("k"));
        if (check === "expired") return new Response("link expired", { status: 410 });
        if (check !== "ok") return new Response("not found", { status: 404 });
        const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
        const { servedByV4, servedHere } = await import("@/core/tenant/directory");
        const tenant = await resolveTenant({ by: "id", value: botId });
        if (!tenant || tenant.archived || !servedHere(tenant))
          return new Response("not found", { status: 404 });
        const ctx = tenantContext(tenant);
        let v4Files: { name: string; data: string }[] = [];
        if (servedByV4(tenant)) {
          const [{ v4DbOf }, { v4TakeoutFiles }] = await Promise.all([
            import("@/app/admin/v4-today.server"),
            import("@/app/admin/v4-export.server"),
          ]);
          v4Files = await v4TakeoutFiles(v4DbOf(ctx), {
            botId: tenant.id,
            tz: ctx.timezone,
            lang: tenant.settings.default_locale ?? "ru",
          });
        }
        const { zip } = await takeoutZip(ctx, new Date(), v4Files);
        const today = new Date().toISOString().slice(0, 10);
        return new Response(new Uint8Array(zip), {
          headers: {
            "content-type": "application/zip",
            "content-disposition": `attachment; filename="shop-data-${today}.zip"`,
            "cache-control": "no-store",
          },
        });
      },
    },
  },
});
