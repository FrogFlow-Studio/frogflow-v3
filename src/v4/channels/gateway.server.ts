import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Tenant } from "@/core/tenant/types";
import { openCase } from "../core/cases/cases";
import { v4DbOf, type V4Db } from "../core/db";
import type { Gateway } from "../core/platform";
import { createHash } from "node:crypto";
import {
  refersToV4Order,
  v4PaidFacts,
  v4PaymentSucceeded,
  v4RefundFacts,
  type V4Paid,
  type V4Refund,
} from "./gateway-facts";

/**
 * Оплата магазина v4 после той же проверки подписи, что у v2. Уведомление не
 * о заказе v4 (числовой заказ v3, открытый до переезда) — "legacy": маршрут
 * отдаёт его пути v3 с копией запроса, деньги доходят до заказа v3. Схема не
 * открыта — 503, шлюз повторит. Флаг обслуживания отсюда не пишется.
 */

const SCHEMA = /schema must be one of|PGRST106/i;

export async function handleV4Gateway(
  kind: Gateway,
  request: Request,
  botId: string,
  tenant: Tenant,
): Promise<Response | "legacy"> {
  const { tenantContext } = await import("@/core/tenant/resolve.server");
  const ctx = tenantContext(tenant);
  const verified = await readVerified(kind, request, ctx);
  if (verified instanceof Response) return verified;
  if (!refersToV4Order(kind, verified)) return "legacy";
  try {
    await applyVerifiedGateway(v4DbOf(ctx), botId, kind, verified);
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message)) {
      return new Response("v4 not connected", { status: 503, headers: { "retry-after": "60" } });
    }
    throw e;
  }
  return ack(kind, verified);
}

/**
 * Записать проверенное уведомление. Неуспешный статус — ignored, книга пустая.
 * Успешный, но без суммы, валюты, номера платежа или заказа — дело продавцу
 * (unapplied): деньги могли прийти, молчать нельзя (13.2).
 */
export async function applyVerifiedGateway(
  db: V4Db,
  botId: string,
  kind: Gateway,
  payload: unknown,
): Promise<"recorded" | "flagged" | "ignored" | "unapplied" | "refunded"> {
  const back = v4RefundFacts(kind, payload);
  if (back) return applyGatewayRefund(db, botId, kind, back);
  const facts = v4PaidFacts(kind, payload);
  if (!facts) {
    if (!v4PaymentSucceeded(kind, payload)) return "ignored";
    await reportUnparsed(db, botId, kind, payload);
    return "unapplied";
  }
  const { recordGatewayPayment } = await import("../core/platform");
  const result = await recordGatewayPayment(db, {
    botId,
    orderId: facts.orderId,
    gateway: kind,
    amountMinor: facts.amountMinor,
    currency: facts.currency,
    externalRef: facts.externalRef,
    ...(facts.note ? { note: facts.note } : {}),
    by: kind,
  });
  if (!result.ok) {
    await reportUnapplied(db, botId, kind, facts, result.code);
    return "unapplied";
  }
  // Закрытый заказ и чужая валюта: запись в книге есть, дело продавцу открывает
  // сама база (событие заказа → open_case, 003). Второе дело здесь было дублем.
  if (result.value.orderClosed || result.value.currencyMismatch) return "flagged";
  return "recorded";
}

async function reportUnapplied(
  db: V4Db,
  botId: string,
  kind: Gateway,
  facts: V4Paid,
  code: string,
): Promise<void> {
  const opened = await openCase(db, {
    botId,
    kind: "payment_unmatched",
    dedupeKey: `pay:${kind}:${facts.externalRef}`,
    by: kind,
    orderId: code === "order_not_found" ? undefined : facts.orderId,
    detail: {
      code,
      amount_minor: facts.amountMinor,
      currency: facts.currency,
      external_ref: facts.externalRef,
      order_id: facts.orderId,
    },
  });
  if (!opened.ok) throw new Error(`v4:${opened.code}`);
}

/**
 * Возврат по уведомлению шлюза (13.10): полный — в книгу на сумму того платежа,
 * доступ снимает база. Частичный (сколько вернули, шлюз не говорит) и возврат
 * платежа, которого нет в книге, — дело продавцу, заказ не трогаем.
 */
async function applyGatewayRefund(
  db: V4Db,
  botId: string,
  kind: Gateway,
  back: V4Refund,
): Promise<"refunded" | "ignored" | "unapplied"> {
  // Метод в книге — как записал платёж recordGatewayPayment: сам шлюз.
  if (back.full) {
    const rows = await db.call("gateway_refund", {
      p_bot_id: botId,
      p_order_id: back.orderId,
      p_method: kind,
      p_payment_ref: back.paymentRef,
      p_by: kind,
    });
    const r = rows[0]?.gateway_refund;
    if (r === "refunded") return "refunded";
    if (r === "skipped") return "ignored";
    if (r !== "unmatched") throw new Error(`v4:gateway_refund:${String(r)}`);
  }
  const opened = await openCase(db, {
    botId,
    kind: "payment_unmatched",
    dedupeKey: `refund:${kind}:${back.paymentRef}`,
    by: kind,
    detail: {
      code: back.full ? "refund_unmatched" : "refund_partial",
      external_ref: back.paymentRef,
      order_id: back.orderId,
    },
  });
  if (!opened.ok) throw new Error(`v4:${opened.code}`);
  return "unapplied";
}

async function reportUnparsed(
  db: V4Db,
  botId: string,
  kind: Gateway,
  payload: unknown,
): Promise<void> {
  // Повтор того же уведомления — то же дело: ключ по телу уведомления.
  const body = JSON.stringify(payload);
  const fp = createHash("sha256").update(body).digest("hex").slice(0, 32);
  const opened = await openCase(db, {
    botId,
    kind: "payment_unmatched",
    dedupeKey: `pay:${kind}:unparsed:${fp}`,
    by: kind,
    detail: { code: "unparsed", gateway: kind, payload: body.slice(0, 4000) },
  });
  if (!opened.ok) throw new Error(`v4:${opened.code}`);
}

function ack(kind: Gateway, payload: unknown): Response {
  if (kind === "robokassa") {
    const inv = (payload as { external_ref?: unknown } | null)?.external_ref;
    return new Response(`OK${inv == null ? "" : String(inv)}`);
  }
  if (kind === "prodamus") return new Response("success");
  return new Response("ok");
}

async function readVerified(
  kind: Gateway,
  request: Request,
  ctx: TenantContext,
): Promise<unknown | Response> {
  if (kind === "stripe") return readStripe(request, ctx);
  if (kind === "kaspi" || kind === "apipay") return readKaspi(request, ctx);
  if (kind === "nowpayments") return readNow(request, ctx);
  if (kind === "prodamus") return readProdamus(request, ctx);
  return readRobokassa(request, ctx);
}

async function readStripe(request: Request, ctx: TenantContext): Promise<unknown | Response> {
  const { stripeFor } = await import("@/core/payments/payment");
  const cfg = await stripeFor(ctx);
  if (!cfg.ready) return new Response("stripe disabled", { status: 403 });
  const raw = await request.text();
  if (raw.length > 256 * 1024) return new Response("too large", { status: 413 });
  const { verifyStripeSignature } = await import("@/core/payments/stripe");
  if (!verifyStripeSignature(raw, request.headers.get("stripe-signature"), cfg.webhookSecret))
    return new Response("bad sign", { status: 400 });
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return new Response("bad json", { status: 400 });
  }
}

async function readKaspi(request: Request, ctx: TenantContext): Promise<unknown | Response> {
  const { kaspiApipayFor } = await import("@/core/payments/payment");
  const cfg = await kaspiApipayFor(ctx);
  if (!cfg.ready) return new Response("kaspi disabled", { status: 403 });
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > 64 * 1024) return new Response("too large", { status: 413 });
  const { verifyKaspiSignature } = await import("@/core/payments/kaspi-apipay");
  if (!verifyKaspiSignature(raw, request.headers.get("x-webhook-signature"), cfg.webhookSecret))
    return new Response("bad sign", { status: 401 });
  try {
    return JSON.parse(raw.toString("utf8")) as unknown;
  } catch {
    return new Response("bad json", { status: 400 });
  }
}

async function readNow(request: Request, ctx: TenantContext): Promise<unknown | Response> {
  const { nowpaymentsFor } = await import("@/core/payments/payment");
  const cfg = await nowpaymentsFor(ctx);
  if (!cfg.ready) return new Response("crypto disabled", { status: 403 });
  const raw = await request.text();
  if (raw.length > 64 * 1024) return new Response("too large", { status: 413 });
  const { verifyIpn } = await import("@/core/payments/nowpayments");
  if (!verifyIpn(raw, request.headers.get("x-nowpayments-sig"), cfg.ipnSecret))
    return new Response("bad sign", { status: 400 });
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return new Response("bad json", { status: 400 });
  }
}

async function readProdamus(request: Request, ctx: TenantContext): Promise<unknown | Response> {
  const { prodamusFor } = await import("@/core/payments/payment");
  const cfg = await prodamusFor(ctx);
  if (!cfg.ready) return new Response("prodamus disabled", { status: 403 });
  const raw = await request.text();
  if (raw.length > 256 * 1024) return new Response("too large", { status: 413 });
  const { parsePhpForm, verifyProdamusSign } = await import("@/core/payments/prodamus");
  let body: Record<string, unknown>;
  try {
    body = (request.headers.get("content-type") ?? "").includes("json")
      ? (JSON.parse(raw) as Record<string, unknown>)
      : parsePhpForm(raw);
  } catch {
    return new Response("bad body", { status: 400 });
  }
  if (!verifyProdamusSign(body, request.headers.get("sign"), cfg.secretKey))
    return new Response("bad sign", { status: 400 });
  const sum = Number(body.sum ?? body.payment_sum);
  return {
    ...body,
    // sum — в валюте формы; currency в теле — валюта карты (13.7).
    form_currency: cfg.currency,
    amount_minor: Number.isFinite(sum) ? Math.round(sum * 100) : body.amount_minor,
    external_ref: body.order_num ?? body.order_id,
  };
}

async function readRobokassa(request: Request, ctx: TenantContext): Promise<unknown | Response> {
  const url = new URL(request.url);
  if (url.pathname.split("/").pop() !== "result") return new Response("ok");
  const posted =
    request.method === "POST" ? new URLSearchParams(await request.text()) : url.searchParams;
  const params = posted.get("OutSum") ? posted : url.searchParams;
  const outSum = params.get("OutSum");
  const invId = params.get("InvId");
  const signature = params.get("SignatureValue");
  if (!outSum || !invId || !signature) return new Response("bad request", { status: 400 });
  const { robokassaFor } = await import("@/core/payments/payment");
  const rk = await robokassaFor(ctx);
  if (!rk.ready) return new Response("robokassa disabled", { status: 403 });
  const shp: Array<[string, string]> = [];
  for (const [k, v] of params.entries()) if (k.toLowerCase().startsWith("shp_")) shp.push([k, v]);
  const { verifyResultSignature, ROBOKASSA_CURRENCY } = await import("@/core/payments/robokassa");
  if (!verifyResultSignature({ outSum, invId, signature, pass2: rk.pass2, shp }))
    return new Response("bad sign", { status: 400 });
  const order = shp.find(([k]) => k.toLowerCase() === "shp_v4order")?.[1] ?? null;
  // Касса Robokassa списывает в своей валюте (OutSum без OutSumCurrency): валюта
  // платежа — валюта кассы, а не заказа. Заказ в другой валюте книга отметит
  // как «валюта не совпала» (13.6).
  const currency = ROBOKASSA_CURRENCY[rk.region === "ru" ? "ru" : "kz"];
  const major = Number(outSum);
  return {
    v4_order_id: order,
    amount_minor: Number.isFinite(major) ? Math.round(major * 100) : 0,
    currency,
    external_ref: invId,
  };
}
