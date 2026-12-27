import { createFileRoute } from "@tanstack/react-router";
import { withNoStore } from "@/app/cache-policy";

/** QR билета для Instagram и WhatsApp: картинку они берут только по ссылке. */
export const Route = createFileRoute("/api/builder/$botId/qr")({
  server: {
    handlers: {
      GET: async ({ request, params }) => withNoStore(await handle(request, params.botId)),
    },
  },
});

async function handle(request: Request, botId: string): Promise<Response> {
  const no = () => new Response("not found", { status: 404 });
  const { qrText } = await import("@/channels/zernio/builder/files.server");
  const text = qrText(botId, new URL(request.url).searchParams.get("t"));
  if (!text) return no();
  const { resolveTenant } = await import("@/core/tenant/resolve.server");
  const tenant = await resolveTenant({ by: "id", value: botId });
  if (!tenant || tenant.settings.served_by !== "v2") return no();
  const { qrPng } = await import("@/core/builder/qr.server");
  return new Response(new Uint8Array(qrPng(text)), { headers: { "content-type": "image/png" } });
}
