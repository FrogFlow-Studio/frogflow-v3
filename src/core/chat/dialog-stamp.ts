/**
 * Отпечаток открытого диалога: время последней реплики. Пока оно то же,
 * ленту из 200 сообщений заново не читаем. Нет строки состояния — один раз
 * всё же читаем (`missing`), дальше при том же отсутствии не повторяем.
 */
export function dialogStamp(
  selected: { telegram_id: number; last_message_at: string } | null,
  selectedId: number | null,
): string {
  if (selectedId === null) return "";
  return selected ? `${selected.telegram_id}:${selected.last_message_at}` : `missing:${selectedId}`;
}

/** Пустой отпечаток — диалог не открыт, ленту не грузим. Тот же — не грузим снова. */
export function threadNeedsReload(prev: string, next: string): boolean {
  return next !== "" && next !== prev;
}
