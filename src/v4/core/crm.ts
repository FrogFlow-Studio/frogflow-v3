import { attempt, type V4Db } from "./db";

/**
 * События заказов в CRM и Google Таблицы (128, модуль crm_integration), как в v3
 * (core/crm/webhook): POST JSON на https-адрес продавца с подписью HMAC. Очередь
 * ставит триггер на событиях заказа; шлёт крон (jobs/crm-send); журнал — здесь.
 */
export const CRM_EVENTS_V4 = [
  "placed",
  "proof",
  "delivered",
  "rejected",
  "status",
  "payment",
  "refund",
] as const;
export type CrmEventV4 = (typeof CRM_EVENTS_V4)[number];

export type CrmHook = { url: string; hasSecret: boolean; events: CrmEventV4[] };

export type CrmLogRow = {
  id: string;
  event: string;
  orderNo: number | null;
  status: "queued" | "sending" | "retry" | "ok" | "unknown" | "dead";
  outcome: string | null;
  httpStatus: number | null;
  attempts: number;
  createdAt: string;
  sentAt: string | null;
  canRetry: boolean;
};

export const CRM_LOG_PAGE = 50;

const eventsOf = (v: unknown): CrmEventV4[] =>
  Array.isArray(v)
    ? v.filter((e): e is CrmEventV4 => (CRM_EVENTS_V4 as readonly string[]).includes(String(e)))
    : [...CRM_EVENTS_V4];

function hookOf(raw: unknown): CrmHook {
  const h = (raw ?? {}) as { url?: unknown; has_secret?: unknown; events?: unknown };
  return {
    url: typeof h.url === "string" ? h.url : "",
    hasSecret: h.has_secret === true,
    events: eventsOf(h.events),
  };
}

export async function crmHookOf(db: V4Db, botId: string): Promise<CrmHook> {
  return hookOf((await db.call("crm_hook_of", { p_bot_id: botId }))[0]?.crm_hook_of);
}

/** Адрес (пусто — выключить), секрет (null — прежний), события. Адрес проверяет вызывающий (safeWebhookUrl). */
export async function setCrmHook(
  db: V4Db,
  botId: string,
  input: { url: string; secret: string | null; events: readonly string[] },
): Promise<{ ok: true; hook: CrmHook } | { ok: false; code: "crm_url" }> {
  const r = await attempt(() =>
    db.call("set_crm_hook", {
      p_bot_id: botId,
      p_url: input.url,
      p_secret: input.secret,
      p_events: input.events.filter((e) => (CRM_EVENTS_V4 as readonly string[]).includes(e)),
    }),
  );
  if (!r.ok) return { ok: false, code: "crm_url" };
  return { ok: true, hook: hookOf(r.value[0]?.set_crm_hook) };
}

export async function crmLog(
  db: V4Db,
  botId: string,
  page = 0,
): Promise<{ rows: CrmLogRow[]; more: boolean }> {
  const r = await db.call("crm_log", {
    p_bot_id: botId,
    p_offset: Math.max(0, page) * CRM_LOG_PAGE,
    p_limit: CRM_LOG_PAGE + 1,
  });
  return {
    rows: r.slice(0, CRM_LOG_PAGE).map((x) => ({
      id: String(x.id),
      event: String(x.event),
      orderNo: x.order_no == null ? null : Number(x.order_no),
      status: String(x.status) as CrmLogRow["status"],
      outcome: x.outcome == null ? null : String(x.outcome),
      httpStatus: x.http_status == null ? null : Number(x.http_status),
      attempts: Number(x.attempts),
      createdAt: String(x.created_at),
      sentAt: x.sent_at == null ? null : String(x.sent_at),
      canRetry: x.can_retry === true,
    })),
    more: r.length > CRM_LOG_PAGE,
  };
}

/** Ручной повтор «неизвестно»/«не доставлено»: то же тело и event_id. false — уже нельзя. */
export async function retryCrm(db: V4Db, botId: string, id: string): Promise<boolean> {
  return (await db.call("crm_retry", { p_bot_id: botId, p_id: id }))[0]?.crm_retry === true;
}

/** Ответ адресата → итог для журнала, как v3 logEntryFor. */
export type PostResult =
  | { ok: true; status: number }
  | { ok: false; error: string; timedOut?: boolean; notSent?: boolean; status?: number };

export function outcomeOf(r: PostResult): { outcome: string; status: number | null } {
  if (r.ok) {
    const good = (r.status >= 200 && r.status < 300) || r.status === 302;
    return { outcome: good ? "ok" : "http", status: r.status };
  }
  if (r.status) return { outcome: "http", status: r.status };
  if (r.timedOut) return { outcome: "timeout", status: null };
  if (r.notSent) return { outcome: "notSent", status: null };
  return { outcome: "network", status: null };
}
