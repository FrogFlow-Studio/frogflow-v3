/**
 * Входящее Zernio для магазина v4 — через очередь v4.jobs (вид zernio_in).
 *
 * Zernio ждёт ответа 2xx не дольше 5 секунд, повторяет неудачные доставки и через
 * 3 дня без успеха снимает вебхук. Ход магазина может ждать дольше (фото чека — до
 * 15 с, ответ в Direct). Поэтому вебхук только ставит задачу (одна вставка,
 * повтор доставки отсекает уникальный ключ события) и отвечает; ход выполняется в
 * фоне сразу после ответа, а если фон не дожил — задачу добирает крон v4 «jobs».
 * Так же устроен приём v3 (строка журнала received + фон + добор).
 *
 * Повтор задачи безопасен: ход магазина и ИИ-продавец отмечают событие до
 * отправки (eventId / claimId), второй прогон того же события молчит.
 */

import type { V4Db } from "../core/db";
import { runJobs, type JobHandler, type RunReport } from "../jobs/runner";

export const ZERNIO_IN = "zernio_in";

/** Ключ события Zernio: его id, иначе задачу не ставим (как v3 без event_id). */
export function zernioEventKey(payload: unknown): string | null {
  const id = (payload as { id?: unknown } | null)?.id;
  return typeof id === "string" && id.trim() ? id.trim().slice(0, 200) : null;
}

/**
 * Поставить событие в очередь. true — новое, false — повтор доставки (уже стоит),
 * null — у события нет id.
 */
export async function enqueueZernio(
  db: V4Db,
  botId: string,
  payload: unknown,
): Promise<boolean | null> {
  const key = zernioEventKey(payload);
  if (!key) return null;
  const r = await db.call("enqueue_job", {
    p_kind: ZERNIO_IN,
    p_dedupe_key: `${botId}:${key}`,
    p_bot_id: botId,
    p_payload: payload as Record<string, unknown>,
  });
  return r[0]?.enqueue_job === true;
}

/** Обработчик задачи: ход магазина по сохранённому событию. Сбой — повтор через минуту. */
export function zernioHandler(
  dispatch: (botId: string, payload: unknown) => Promise<unknown>,
): JobHandler {
  return async (job) => {
    if (!job.botId) return { ok: true };
    try {
      await dispatch(job.botId, job.payload);
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : String(e),
        retryInSec: 60,
      };
    }
  };
}

/** Фон после ответа вебхуку: взять поставленные события этого магазина и выполнить. */
export async function drainZernio(
  db: V4Db,
  botId: string,
  dispatch: (botId: string, payload: unknown) => Promise<unknown>,
  opts: { budgetMs?: number; now?: () => number } = {},
): Promise<RunReport> {
  return runJobs(
    db,
    { [ZERNIO_IN]: zernioHandler(dispatch) },
    {
      botIds: [botId],
      budgetMs: opts.budgetMs ?? 100_000,
      limit: 10,
      ...(opts.now ? { now: opts.now } : {}),
    },
  );
}
