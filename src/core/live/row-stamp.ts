import { serverFailure } from "@/lib/server-failure";

/**
 * Отпечаток списка для живого обновления: время последней строки и сколько
 * их. Удаление не двигает время, поэтому в ключе есть и число.
 */
export type RowStamp = { latest: string | null; count: number };

export function rowStampKey(s: RowStamp): string {
  return `${s.count}:${s.latest ?? ""}`;
}

type Err = { message: string } | null;

/** Два коротких чтения (последняя строка и count) в один отпечаток. Сбой — ошибка, не «пусто». */
export async function readRowStamp(
  latest: PromiseLike<{ data: unknown; error: Err }>,
  counted: PromiseLike<{ count: number | null; error: Err }>,
  what: string,
): Promise<RowStamp> {
  const [last, all] = await Promise.all([latest, counted]);
  const error = last.error ?? all.error;
  if (error) throw serverFailure(`${what}: ${error.message}`);
  const row = (last.data as { updated_at?: string | null }[] | null)?.[0];
  return { latest: row?.updated_at ?? null, count: all.count ?? 0 };
}
