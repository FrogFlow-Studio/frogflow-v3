import type { ZernioFailure } from "./errors";

/**
 * Лимит Zernio 429 (60 запросов в минуту на весь ключ, общий для всех
 * магазинов): ответ покупателю ждёт Retry-After, если он не длиннее
 * maxWaitSec, и уходит ещё раз. 429 — «не принято», повтор не задвоит
 * сообщение. 05.12 BOVI терял так ответы консультанта, 07.12 AATeach —
 * карточки оплаты, пока резервный крон выбирал лимит. Тесты ставят sleep 0.
 */
export const RATE_LIMIT_RETRY = {
  maxWaitSec: 20,
  sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
};

/** Через сколько секунд повторить отправку после 429 Zernio, или null — не повторять. */
export function retryAfter429(r: { ok: boolean; failure?: ZernioFailure | null }): number | null {
  if (r.ok || r.failure?.status !== 429) return null;
  const sec = r.failure.retryAfterSec ?? 60;
  return sec <= RATE_LIMIT_RETRY.maxWaitSec ? sec : null;
}

export async function waitBeforeRetry(sec: number): Promise<void> {
  await RATE_LIMIT_RETRY.sleep(Math.max(1, sec) * 1000 + 500);
}

/**
 * Отправка с одним повтором после 429 Zernio: `send(suffix)` — тот же запрос,
 * suffix добавляется к области ключа идемпотентности повтора (Zernio мог
 * запомнить отказ под первым ключом).
 */
export async function sendRetrying429<R extends { ok: boolean; failure?: ZernioFailure | null }>(
  send: (retrySuffix?: string) => Promise<R>,
): Promise<R> {
  const first = await send();
  const sec = retryAfter429(first);
  if (sec === null) return first;
  await waitBeforeRetry(sec);
  return send(":429");
}
