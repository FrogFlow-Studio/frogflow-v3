import type { TenantContext } from "@/core/tenant/resolve.server";
import { UserError } from "@/core/i18n/user-error";
import { attempt, v4DbOf, type V4Db } from "@/v4/core/db";
import { outcomeOf, type PostResult } from "@/v4/core/crm";

type Post = (
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
) => Promise<PostResult>;

/**
 * «Проверить вебхук» магазина v4 (128): событие `ping` с той же подписью и
 * заголовками, что у настоящих, сразу; метка «не чаще раза в 10 секунд» — условная
 * запись в базе (crm_ping_claim), итог — строка журнала.
 */
export async function pingV4Crm(
  ctx: Pick<TenantContext, "db" | "tenant">,
  deps: { db?: V4Db; post?: Post; now?: Date } = {},
): Promise<{ ok: true; status: number } | { ok: false; error: string; status: number | null }> {
  const db = deps.db ?? v4DbOf(ctx);
  const claim = await attempt(() => db.call("crm_ping_claim", { p_bot_id: ctx.tenant.id }));
  if (!claim.ok) throw new UserError("err.admin.crmSaveFirst", "Сначала сохраните адрес вебхука.");
  const row = claim.value[0];
  if (!row)
    throw new UserError(
      "err.admin.crmPingWait",
      "Проверять вебхук можно не чаще раза в 10 секунд.",
    );
  const { postPinned, safeWebhookUrl, signBody } = await import("@/core/crm/webhook");
  const eventId = String(row.event_id);
  const url = String(row.url);
  const secret = String(row.secret ?? "");
  const body = JSON.stringify({
    event: "ping",
    event_id: eventId,
    at: (deps.now ?? new Date()).toISOString(),
    shop_id: ctx.tenant.id,
  });
  const r: PostResult = safeWebhookUrl(url)
    ? await (deps.post ?? postPinned)(
        url,
        {
          "content-type": "application/json",
          "x-frogflow-event": "ping",
          ...(secret ? { "x-frogflow-signature": signBody(body, secret) } : {}),
        },
        body,
        10_000,
      )
    : { ok: false, error: "blocked" };
  const o = r.ok || r.error !== "blocked" ? outcomeOf(r) : { outcome: "blocked", status: null };
  await db.call("crm_ping_log", {
    p_bot_id: ctx.tenant.id,
    p_event_id: eventId,
    p_outcome: o.outcome,
    p_status: o.status,
  });
  return o.outcome === "ok"
    ? { ok: true, status: o.status ?? 200 }
    : { ok: false, error: r.ok ? `HTTP ${r.status}` : r.error, status: o.status };
}
