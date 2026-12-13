import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";

/**
 * Срок хранения очередей v4 (120, пара крона v3 `retention`): отработанные
 * входящие telegram_in/zernio_in, заявки входящих и корзины с сайта (155)
 * старше 14 дней. Порциями,
 * пока не кончится остаток или бюджет: следующий запуск доберёт.
 */
export type V4Prune = { jobs: number; claims: number; handoffs: number; done: boolean };

export async function pruneV4Queues(
  db: V4Db,
  opts: { now?: Date; budgetMs?: number; limit?: number } = {},
): Promise<V4Prune> {
  const stop = Date.now() + (opts.budgetMs ?? 20_000);
  const out: V4Prune = { jobs: 0, claims: 0, handoffs: 0, done: false };
  do {
    const v = (
      await db.call("prune_queues", {
        p_now: (opts.now ?? new Date()).toISOString(),
        p_limit: opts.limit ?? 5000,
      })
    )[0]?.prune_queues as
      | { jobs?: unknown; claims?: unknown; handoffs?: unknown; done?: unknown }
      | undefined;
    if (!v || typeof v !== "object") throw serverFailure("v4.prune_queues: пустой ответ");
    out.jobs += Number(v.jobs ?? 0);
    out.claims += Number(v.claims ?? 0);
    out.handoffs += Number(v.handoffs ?? 0);
    out.done = v.done === true;
  } while (!out.done && Date.now() < stop);
  return out;
}
