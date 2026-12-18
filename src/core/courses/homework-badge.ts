import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import { HW_KEY_PREFIX } from "./homework";
import { listHomework, waitingCount } from "./homework.server";

/**
 * Бейдж «Домашние задания» в шапке. Шапка грузится на каждой странице, а
 * очередь — все строки `hw_*` с текстами сдач. Сначала читаем только
 * `updated_at` самой свежей строки (каждая сдача и проверка его повышает);
 * пока он тот же, счёт берётся из памяти функции. Срок памяти ограничен:
 * строка без отметки времени и удаление не самой свежей устареют не дольше,
 * чем на `TTL_MS`. Без отметки счёт не запоминается. Разбор работы ученика
 * по-прежнему читает саму запись.
 */
const TTL_MS = 2 * 60_000;
const MAX_ENTRIES = 500;
const cache = new Map<string, { stamp: string; at: number; waiting: number }>();

/** Сколько работ на проверке. Сбой чтения — ошибка, а не «0». */
export async function waitingHomeworkCount(ctx: TenantContext, now = Date.now()): Promise<number> {
  const { data, error } = await ctx.db
    .from("app_settings")
    .select("updated_at")
    .like("key", `${HW_KEY_PREFIX}%`)
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error) throw serverFailure(`домашние задания не прочитаны: ${error.message}`);
  const row = (data ?? [])[0] as { updated_at?: string | null } | undefined;
  if (!row) return 0;
  const stamp = row.updated_at ?? null;
  const hit = cache.get(ctx.tenant.id);
  if (stamp && hit && hit.stamp === stamp && now - hit.at < TTL_MS) return hit.waiting;
  const waiting = waitingCount(await listHomework(ctx));
  if (stamp) {
    if (cache.size >= MAX_ENTRIES) cache.clear();
    cache.set(ctx.tenant.id, { stamp, at: now, waiting });
  }
  return waiting;
}
