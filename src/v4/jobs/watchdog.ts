import type { V4Db } from "../core/db";
import { catalog } from "../channels/turn/catalog";
import { emptyMemory } from "../channels/turn/memory";

/**
 * Сторож магазинов v4 (133, этап 10.1): раз в час на магазин — проба каталога
 * (бот собирает первый экран, ничего не пишет и не шлёт) и сигналы книги
 * (покупатели без ответа, застрявшие уведомления). Плохо — дело bot_silent
 * оператору (база, одно в час). Проба не дольше 10 с: зависшая — «упала».
 */
export type WatchResult = { ok: boolean; probeOk: boolean; unanswered: number; stuck: number };

const PROBE_MS = 10_000;

export async function probeCatalog(db: V4Db, botId: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const turn = catalog(db, botId, "telegram", emptyMemory());
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), PROBE_MS);
    });
    const r = await Promise.race([turn, timeout]);
    return Boolean(r?.delivery);
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Проверить магазин, если пора (последний прогон старше 55 минут); null — ещё рано. */
export async function watchShop(
  db: V4Db,
  botId: string,
  now?: Date,
  probe: (db: V4Db, botId: string) => Promise<boolean> = probeCatalog,
): Promise<WatchResult | null> {
  const at = now ? { p_now: now.toISOString() } : {};
  const due = await db.call("watch_due", { p_bot_id: botId, ...at });
  if (due[0]?.watch_due !== true) return null;
  const probeOk = await probe(db, botId);
  const rows = await db.call("watch_record", { p_bot_id: botId, p_probe_ok: probeOk, ...at });
  const r = (rows[0]?.watch_record ?? {}) as Record<string, unknown>;
  return {
    ok: r.ok === true,
    probeOk,
    unanswered: Number(r.unanswered ?? 0),
    stuck: Number(r.stuck ?? 0),
  };
}
