import { createFileRoute } from "@tanstack/react-router";
import { withNoStore } from "@/app/cache-policy";
import { previewWebhookResponse } from "@/lib/preview";

/**
 * Событие для бота из конструктора «Свой бот»: сайт, CRM или таблица владельца сообщает, что
 * случилось с клиентом, и бот начинает нужный шаг. Ключ — в заголовке Authorization: Bearer
 * или в адресе (?key=), если сервис заголовков не умеет.
 */
export const Route = createFileRoute("/api/builder/$botId")({
  server: {
    handlers: {
      POST: async ({ request, params }) => withNoStore(await handle(request, params.botId)),
    },
  },
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

async function handle(request: Request, botId: string): Promise<Response> {
  const preview = previewWebhookResponse();
  if (preview) return preview;
  // Чужой адрес и неверный ключ отвечают одинаково: по ответу бота не угадать.
  const no = () => json(401, { ok: false, error: "bad_key" });
  if (!/^[0-9a-f-]{36}$/i.test(botId)) return no();
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const tenant = await resolveTenant({ by: "id", value: botId });
  if (!tenant || tenant.settings.served_by !== "v2") return no();
  const ctx = tenantContext(tenant);
  const { linkKeyFits } = await import("@/core/builder/link-key.server");
  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!linkKeyFits(ctx, bearer ?? new URL(request.url).searchParams.get("key"))) return no();
  const { INBOUND_BYTES, serviceEvent } =
    await import("@/channels/telegram/builder/inbound.server");
  if (Number(request.headers.get("content-length") ?? 0) > INBOUND_BYTES)
    return json(413, { ok: false, error: "too_large" });
  try {
    const { status, body } = await serviceEvent(ctx, await request.text());
    return json(status, body);
  } catch (e) {
    const { reportError } = await import("@/lib/errors");
    await reportError(e, { where: "builder.inbound", botId });
    return json(500, { ok: false, error: "server_error" });
  }
}
