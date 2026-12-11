/**
 * Входящее Telegram для магазина v4 — через очередь v4.jobs (вид telegram_in),
 * как Zernio (разбор 4.6, 5.6).
 *
 * Ход магазина качает файл чека, крутит RPC и шлёт карточку; внутри запроса это
 * долго, и Telegram повторяет апдейт. Поэтому вебхук только ставит задачу (одна
 * вставка, повтор доставки отсекает update_id) и отвечает 200; ход выполняется в
 * фоне сразу после ответа, а если фон не дожил — задачу добирает крон v4 «jobs».
 *
 * Повтор задачи безопасен: ход магазина (runShopHook → claimInbound) и ветка
 * продавца (sellerOnce) отмечают update_id до отправки, второй прогон молчит.
 */

import type { V4Db } from "../core/db";
import { runJobs, type RunReport } from "../jobs/runner";
import { zernioHandler } from "./zernio-queue";

export const TELEGRAM_IN = "telegram_in";

/** Ключ апдейта Telegram: его update_id, иначе задачу не ставим. */
export function telegramUpdateKey(update: unknown): string | null {
  const id = (update as { update_id?: unknown } | null)?.update_id;
  return typeof id === "number" && Number.isSafeInteger(id) ? String(id) : null;
}

/**
 * Поставить апдейт в очередь. true — новый, false — повтор доставки (уже стоит),
 * null — у апдейта нет update_id.
 */
export async function enqueueTelegram(
  db: V4Db,
  botId: string,
  update: unknown,
): Promise<boolean | null> {
  const key = telegramUpdateKey(update);
  if (!key) return null;
  const r = await db.call("enqueue_job", {
    p_kind: TELEGRAM_IN,
    p_dedupe_key: `${botId}:${key}`,
    p_bot_id: botId,
    p_payload: update as Record<string, unknown>,
  });
  return r[0]?.enqueue_job === true;
}

/** Обработчик задачи: тот же, что у Zernio — ход по сохранённому апдейту, сбой — повтор через минуту. */
export const telegramHandler = zernioHandler;

/** Фон после ответа вебхуку: взять поставленные апдейты этого магазина и выполнить. */
export async function drainTelegram(
  db: V4Db,
  botId: string,
  dispatch: (botId: string, update: unknown) => Promise<unknown>,
  opts: { budgetMs?: number; now?: () => number } = {},
): Promise<RunReport> {
  return runJobs(
    db,
    { [TELEGRAM_IN]: telegramHandler(dispatch) },
    {
      botIds: [botId],
      budgetMs: opts.budgetMs ?? 100_000,
      limit: 10,
      ...(opts.now ? { now: opts.now } : {}),
    },
  );
}
