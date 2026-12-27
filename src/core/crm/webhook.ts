import { createHmac, randomUUID } from "node:crypto";
import type { Json } from "@/core/db-types";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { getSetting, setSetting } from "@/core/settings/settings";
import { isPrivateAddress, safeWebhookUrl } from "./safe-url";

export { isPrivateAddress, safeWebhookUrl };

/**
 * Интеграция с CRM и Таблицами (модуль crm_integration): события заказа
 * уходят POST-запросом JSON на адрес продавца — amoCRM/Bitrix24 через их
 * входящие вебхуки, Google Таблицы через веб-приложение Apps Script, Make,
 * Zapier. Подпись — HMAC-SHA256 тела секретом продавца в заголовке
 * `X-FrogFlow-Signature: sha256=<hex>`. Доставка — через outbox; каждая отправка
 * видна в журнале доставки (core/crm/log). Заведомо не ушедшее (соединения не
 * было) и ответ 4xx повторяются с растущей паузой; таймаут, обрыв и 5xx сами
 * не повторяются — событие могло дойти, его повторяет продавец из журнала с
 * тем же `event_id`.
 * Адрес — только https и не во внутреннюю сеть (защита от SSRF).
 */
export const CRM_KEY = "crm_webhook";

export const CRM_EVENTS = [
  "placed",
  "proof",
  "delivered",
  "delivery_failed",
  "rejected",
  "status",
  "payment",
  "refund",
  "courier",
] as const;
export type CrmEvent = (typeof CRM_EVENTS)[number];

export type CrmConfig = { url: string; secret: string; events: CrmEvent[] };

export function parseCrm(raw: string | null | undefined): CrmConfig | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<CrmConfig>;
    if (typeof p.url !== "string" || !safeWebhookUrl(p.url)) return null;
    const events = Array.isArray(p.events)
      ? p.events.filter((e): e is CrmEvent => (CRM_EVENTS as readonly string[]).includes(e))
      : [...CRM_EVENTS];
    return { url: p.url, secret: typeof p.secret === "string" ? p.secret : "", events };
  } catch {
    return null;
  }
}

type ResolvedAddress = { address: string; family: number };
type LookupCallback = (
  err: Error | null,
  address: string | ResolvedAddress[],
  family?: number,
) => void;

/**
 * lookup для соединения: резолвит имя один раз, проверяет все адреса и
 * отдаёт сокету именно проверенный. Так подмена DNS между проверкой и
 * запросом (DNS rebinding) не срабатывает — второго резолва нет.
 */
export function pinnedLookup(
  resolve: (host: string) => Promise<ResolvedAddress[]> = async (host) => {
    const { lookup } = await import("node:dns/promises");
    return lookup(host, { all: true, verbatim: true });
  },
) {
  return (hostname: string, options: { all?: boolean }, cb: LookupCallback): void => {
    resolve(hostname).then(
      (addrs) => {
        if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address)))
          return cb(new Error("адрес вебхука ведёт во внутреннюю сеть"), "", 0);
        if (options.all) return cb(null, addrs);
        cb(null, addrs[0]!.address, addrs[0]!.family);
      },
      (e: unknown) => cb(e instanceof Error ? e : new Error(String(e)), "", 0),
    );
  };
}

/** Ошибки, после которых запрос заведомо не ушёл: соединения не было. */
const NOT_SENT_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

/** timedOut — ответа не дождались; notSent — запрос заведомо не ушёл (повтор безопасен). */
export type PinnedFailure = { ok: false; error: string; timedOut?: boolean; notSent?: boolean };

/** Сколько ответа чужого сервиса читаем: остальное обрывается вместе с соединением. */
const BODY_MAX = 64 * 1024;

type Pinned = {
  method: "GET" | "POST";
  url: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
};

/**
 * Запрос по https с закреплённым адресом (pinnedLookup). Редиректы не
 * выполняются: ответ 3xx возвращается как есть. Сертификат проверяется по
 * имени из адреса.
 */
export async function requestPinned(
  o: Pinned,
): Promise<{ ok: true; status: number; body: string; location?: string } | PinnedFailure> {
  const { request } = await import("node:https");
  const u = new URL(o.url);
  return new Promise((done) => {
    const req = request(
      u,
      {
        method: o.method,
        headers: {
          ...o.headers,
          ...(o.body === undefined ? {} : { "content-length": String(Buffer.byteLength(o.body)) }),
        },
        lookup: pinnedLookup() as never,
        signal: AbortSignal.timeout(o.timeoutMs),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () =>
          done({
            ok: true,
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).subarray(0, BODY_MAX).toString("utf8"),
            ...(res.headers.location ? { location: res.headers.location } : {}),
          });
        res.on("data", (c: Buffer) => {
          chunks.push(c);
          size += c.length;
          if (size < BODY_MAX) return;
          finish();
          res.destroy();
        });
        res.on("end", finish);
        res.on("error", (e) => done({ ok: false, error: e.message }));
      },
    );
    req.on("error", (e) =>
      done({
        ok: false,
        error: e.message,
        ...(e.name === "TimeoutError" || (e as { code?: string }).code === "ABORT_ERR"
          ? { timedOut: true }
          : {}),
        ...(NOT_SENT_CODES.has((e as { code?: string }).code ?? "") ? { notSent: true } : {}),
      }),
    );
    req.end(o.body);
  });
}

/** POST, у которого важен только код ответа. */
export async function postPinned(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
): Promise<{ ok: true; status: number } | PinnedFailure> {
  const r = await requestPinned({ method: "POST", url, headers, body, timeoutMs });
  return r.ok ? { ok: true, status: r.status } : r;
}

export function signBody(body: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

export async function loadCrm(ctx: TenantContext): Promise<CrmConfig | null> {
  return parseCrm(await getSetting(ctx, CRM_KEY));
}

export async function saveCrm(ctx: TenantContext, cfg: CrmConfig | null): Promise<void> {
  await setSetting(ctx, CRM_KEY, cfg ? JSON.stringify(cfg) : "");
}

/** Тело события: заказ плоско, позиции списком — то, что удобно положить строкой в таблицу. */
export async function crmPayload(
  ctx: TenantContext,
  event: string,
  orderId: number,
  extra: Record<string, Json | undefined> = {},
): Promise<Record<string, Json> | null> {
  const { data: o } = await ctx.db
    .from("orders")
    .select(
      "id, order_no, display_no, status, total, currency, platform, display_name, username, contact, customer_email, country_name, fulfillment_kind, created_at, order_items(name_snapshot, quantity, price_snapshot)",
    )
    .eq("id", orderId)
    .maybeSingle();
  if (!o) return null;
  return {
    event: `order.${event}`,
    at: new Date().toISOString(),
    shop_id: ctx.tenant.id,
    /** Один на событие; повтор из журнала несёт тот же — CRM отбросит дубль. */
    event_id: randomUUID(),
    order: {
      id: o.id,
      number: o.display_no ?? o.order_no,
      status: o.status,
      total: Number(o.total),
      currency: o.currency,
      channel: o.platform,
      customer: o.display_name,
      username: o.username,
      phone: o.contact,
      email: o.customer_email,
      country: o.country_name,
      kind: o.fulfillment_kind,
      created_at: o.created_at,
      items: (o.order_items ?? []).map((i) => ({
        name: i.name_snapshot,
        qty: i.quantity,
        price: Number(i.price_snapshot),
      })),
    },
    details: extra as Json,
  };
}

/** Поставить событие в очередь доставки (core/outbox); ушлёт минутный крон. */
export async function queueCrmEvent(
  ctx: TenantContext,
  event: string,
  orderId: number,
  extra: Record<string, Json | undefined> = {},
): Promise<boolean> {
  if (!ctx.tenant.modules.crm_integration) return false;
  if (!(CRM_EVENTS as readonly string[]).includes(event)) return false;
  const cfg = await loadCrm(ctx);
  if (!cfg || !cfg.events.includes(event as CrmEvent)) return false;
  const body = await crmPayload(ctx, event, orderId, extra);
  if (!body) return false;
  const { enqueueOutbox } = await import("@/core/outbox/outbox");
  await enqueueOutbox(
    ctx,
    {
      kind: "crm_webhook",
      target: { channel: "webhook", url: cfg.url },
      text: JSON.stringify(body),
      orderId,
      audience: "admin",
    },
    null,
  );
  return true;
}
