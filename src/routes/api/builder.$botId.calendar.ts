import { createFileRoute } from "@tanstack/react-router";
import { withNoStore } from "@/app/cache-policy";

/**
 * Записи «Своего бота» для Google Календаря, Apple и Outlook: они сами перечитывают ленту по
 * адресу. Заголовков календари не шлют, поэтому ключ в адресе; он свой, событий с ним не прислать.
 */
export const Route = createFileRoute("/api/builder/$botId/calendar")({
  server: {
    handlers: {
      GET: async ({ request, params }) => withNoStore(await handle(request, params.botId)),
    },
  },
});

async function handle(request: Request, botId: string): Promise<Response> {
  const no = () => new Response("not found", { status: 404 });
  if (!/^[0-9a-f-]{36}$/i.test(botId)) return no();
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const tenant = await resolveTenant({ by: "id", value: botId });
  if (!tenant || tenant.settings.served_by !== "v2") return no();
  const ctx = tenantContext(tenant);
  const { calendarKeyFits } = await import("@/core/builder/link-key.server");
  if (!calendarKeyFits(ctx, new URL(request.url).searchParams.get("key"))) return no();
  const { takeShared } = await import("@/core/storefront/rate-limit");
  if (!(await takeShared(ctx, "builder_ics", "bot", { limit: 60, windowMs: 60_000 })))
    return new Response("too many", { status: 429 });
  try {
    const { bookedEvents } = await import("@/core/builder/calendar.server");
    const { calendarFeed } = await import("@/core/builder/ics");
    const now = new Date();
    return new Response(calendarFeed(tenant.name, await bookedEvents(ctx, now), now), {
      headers: { "content-type": "text/calendar; charset=utf-8" },
    });
  } catch (e) {
    // Пустая лента стёрла бы записи из календаря владельца: честная ошибка оставит прежние.
    const { reportError } = await import("@/lib/errors");
    await reportError(e, { where: "builder.calendar", botId });
    return new Response("error", { status: 500 });
  }
}
