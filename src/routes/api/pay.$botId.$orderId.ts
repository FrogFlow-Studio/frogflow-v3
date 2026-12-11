import { createFileRoute } from "@tanstack/react-router";

/**
 * Переход на форму Продамуса по заказу (core/payments/prodamus-redirect):
 * Instagram дописывает к ссылке `fbclid`, и форма отвечала «Ошибкой подписи».
 * Здесь лишние параметры отбрасываются, заказ проверяется заново, и браузер
 * уходит на чистую подписанную ссылку. Только клиенты на v2 (servedByV2).
 */
export const Route = createFileRoute("/api/pay/$botId/$orderId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => handle(request, params.botId, params.orderId),
    },
  },
});

const GONE = [
  "Эта ссылка на оплату больше не действует. Вернитесь в чат магазина.",
  "Бұл төлем сілтемесі енді жарамсыз. Дүкен чатына оралыңыз.",
  "This payment link is no longer valid. Please go back to the shop chat.",
  "Bu to‘lov havolasi endi amal qilmaydi. Do‘kon chatiga qayting.",
].join("\n\n");

const noStore = { "cache-control": "no-store" };

async function handle(request: Request, botId: string, rawOrderId: string): Promise<Response> {
  const orderId = Number(rawOrderId);
  if (!/^[0-9a-f-]{36}$/i.test(botId) || !/^\d{1,12}$/.test(rawOrderId) || !(orderId > 0))
    return new Response("not found", { status: 404, headers: noStore });
  const { env } = await import("@/config/env");
  const { verifyPayRedirect, prodamusLinkForOrder } =
    await import("@/core/payments/prodamus-redirect");
  const t = new URL(request.url).searchParams.get("t");
  if (!verifyPayRedirect(env().SESSION_SECRET, botId, orderId, t))
    return new Response("not found", { status: 404, headers: noStore });
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const { servedByV2 } = await import("@/core/tenant/directory");
  const tenant = await resolveTenant({ by: "id", value: botId });
  if (!tenant || tenant.archived || !servedByV2(tenant))
    return new Response("not found", { status: 404, headers: noStore });
  const url = await prodamusLinkForOrder(tenantContext(tenant), orderId);
  if (!url)
    return new Response(GONE, {
      status: 410,
      headers: { ...noStore, "content-type": "text/plain; charset=utf-8" },
    });
  return new Response(null, { status: 302, headers: { ...noStore, location: url } });
}
