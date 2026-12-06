import { createFileRoute } from "@tanstack/react-router";
import { previewWebhookResponse } from "@/lib/preview";

/**
 * IPN NOWPayments (оплата криптой, core/payments/nowpayments): один адрес на
 * платформу, арендатор — в пути. Подпись x-nowpayments-sig по телу, секрет
 * IPN — у продавца. Неверная подпись — 400; верная, но не «finished», —
 * 200 без действий (NOWPayments пришлёт следующий статус сам).
 */
export const Route = createFileRoute("/api/nowpayments/$botId")({
  server: {
    handlers: {
      POST: ({ request, params }) => handle(request, params.botId),
    },
  },
});

async function handle(request: Request, botId: string): Promise<Response> {
  const preview = previewWebhookResponse();
  if (preview) return preview;
  if (!/^[0-9a-f-]{36}$/i.test(botId)) return new Response("not found", { status: 404 });
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const tenant = await resolveTenant({ by: "id", value: botId });
  const { laneOf } = await import("@/core/tenant/directory");
  // Заказ v3, открытый до переезда магазина на v4, оплачивается по пути v3 (дыра 9).
  let legacyV3 = false;
  if (tenant && laneOf(tenant.settings.served_by) === "v4") {
    const { handleV4Gateway } = await import("@/v4/channels/gateway.server");
    const copy = request.clone();
    const v4 = await handleV4Gateway("nowpayments", request, botId, tenant);
    if (v4 !== "legacy") return v4;
    request = copy;
    legacyV3 = true;
  }
  // Платежи клиента прежней платформы v2 не принимает (servedByV2).
  if (!tenant || (laneOf(tenant.settings.served_by) !== "v2" && !legacyV3))
    return new Response("not found", { status: 404 });
  const ctx = tenantContext(tenant);
  const { nowpaymentsFor } = await import("@/core/payments/payment");
  const cfg = await nowpaymentsFor(ctx);
  if (!cfg.ready) return new Response("crypto disabled", { status: 403 });

  const raw = await request.text();
  if (raw.length > 64 * 1024) return new Response("too large", { status: 413 });
  const { verifyIpn, ipnOutcome } = await import("@/core/payments/nowpayments");
  if (!verifyIpn(raw, request.headers.get("x-nowpayments-sig"), cfg.ipnSecret))
    return new Response("bad sign", { status: 400 });
  const ipn = JSON.parse(raw) as import("@/core/payments/nowpayments").Ipn;
  const orderId = Number(ipn.order_id);
  if (!Number.isInteger(orderId) || orderId <= 0) return new Response("bad order", { status: 400 });

  const { getOrder } = await import("@/core/orders/orders");
  const order = await getOrder(ctx, orderId);
  if (!order) return new Response("order not found", { status: 404 });
  const { amountDueNow } = await import("@/core/fulfillment/fulfillment");
  const expected = await amountDueNow(ctx, {
    total: Number(order.total),
    fulfillment_kind: order.fulfillment_kind,
  });
  if ((ipn.payment_status ?? "").toLowerCase() === "refunded") {
    const { applyProviderRefund } = await import("@/app/payments/provider-refund.server");
    const payRef = String(ipn.payment_id ?? ipn.invoice_id ?? "");
    try {
      const r = await applyProviderRefund(ctx, orderId, "NOWPayments", payRef);
      if (r === "unmatched") {
        const { notifyAdminsHtml } = await import("@/channels/telegram/notify");
        const shown = order.display_no ?? order.order_no ?? order.id;
        await notifyAdminsHtml(
          ctx,
          `⚠️ NOWPayments вернул платёж ${payRef} по заказу #${shown}, он не засчитан в оплату — проверьте кабинет NOWPayments.`,
          { orderId, kind: "delivery_failure" },
        ).catch((e) => console.error(`[nowpayments:${botId}] уведомление`, e));
      }
    } catch (e) {
      console.error(`[nowpayments:${botId}] возврат по заказу #${orderId}`, e);
      return new Response("failed", { status: 500 });
    }
    return new Response("ok");
  }
  const outcome = ipnOutcome(ipn, { amount: expected, currency: order.currency });
  const ref = String(ipn.payment_id ?? ipn.invoice_id ?? "");

  const unapplied = {
    amount: Number(ipn.price_amount) || expected,
    currency: String(ipn.price_currency ?? order.currency).toUpperCase(),
    provider: "NOWPayments",
    ref,
  };
  if (outcome === "partial" || outcome === "mismatch") {
    // Не полная оплата и чужая сумма: заказ не подтверждаем, платёж остаётся в журнале.
    const { reportUnappliedPayment } = await import("@/app/payments/unapplied-payment.server");
    await reportUnappliedPayment(ctx, order, "payment_mismatch", {
      ...unapplied,
      status: outcome === "partial" ? "partially_paid" : undefined,
    });
    return new Response("ok");
  }
  if (outcome !== "paid") return new Response("ok");

  const { markPaidOnline } = await import("@/core/payments/payment");
  const r = await markPaidOnline(ctx, orderId, expected, "NOWPayments", ref);
  if (r.closed) {
    const { reportUnappliedPayment } = await import("@/app/payments/unapplied-payment.server");
    await reportUnappliedPayment(ctx, order, "payment_on_closed", {
      ...unapplied,
      amount: expected,
      status: r.status,
    });
  }
  if (r.ok && !r.alreadyDone) {
    const { runInBackground } = await import("@/lib/background");
    await runInBackground(async () => {
      try {
        const { afterPaidOnline } = await import("@/app/payments/paid-online.server");
        await afterPaidOnline(ctx, orderId);
      } catch (e) {
        console.error(`[nowpayments:${botId}] выдача после оплаты`, e);
      }
    }, "nowpayments.paid");
  }
  return new Response("ok");
}
