import { outcomeOf, type PostResult } from "../core/crm";
import type { V4Db } from "../core/db";

/**
 * Отправка событий заказов в CRM продавца (128): берёт из очереди до 10 событий
 * магазина (crm_claim — условная запись «в отправку», второй крон их не возьмёт),
 * шлёт с подписью и пишет итог. Таймаут, обрыв и 5xx не повторяются (могло дойти):
 * «неизвестно», повтор — вручную из журнала с тем же event_id.
 */
export type CrmPost = (
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
) => Promise<PostResult>;

export type CrmTools = {
  post: CrmPost;
  sign: (body: string, secret: string) => string;
  safeUrl: (url: string) => boolean;
};

export async function sendCrmEvents(
  db: V4Db,
  botId: string,
  tools: CrmTools,
  opts: { deadline: number; now?: () => number; limit?: number } = { deadline: Infinity },
): Promise<{ sent: number; failed: number }> {
  const now = opts.now ?? Date.now;
  let sent = 0;
  let failed = 0;
  // По одному: взятое «в отправку» уходит сразу, после срока прохода новое не берём.
  for (let i = 0; i < (opts.limit ?? 10); i++) {
    // Запас на одну отправку (тайм-аут 10 с): не начинаем то, что не успеем.
    if (now() + 11_000 >= opts.deadline) break;
    const d = (await db.call("crm_claim", { p_bot_id: botId, p_limit: 1 }))[0];
    if (!d) break;
    const id = String(d.id);
    const url = String(d.url);
    const body = String(d.body);
    let res: { outcome: string; status: number | null };
    if (!tools.safeUrl(url)) res = { outcome: "blocked", status: null };
    else {
      const secret = String(d.secret ?? "");
      res = outcomeOf(
        await tools.post(
          url,
          {
            "content-type": "application/json",
            "x-frogflow-event": `order.${String(d.event)}`,
            ...(secret ? { "x-frogflow-signature": tools.sign(body, secret) } : {}),
          },
          body,
          10_000,
        ),
      );
    }
    await db.call("crm_result", {
      p_bot_id: botId,
      p_id: id,
      p_outcome: res.outcome,
      p_status: res.status,
    });
    if (res.outcome === "ok") sent++;
    else failed++;
  }
  return { sent, failed };
}
