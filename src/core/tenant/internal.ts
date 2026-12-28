/**
 * Служебные арендаторы платформы: не клиенты, а стенды. Их платежи и планы
 * — тестовые записи, поэтому в выручку и прочие деловые сводки не попадают.
 * Новые стенды помечаются в `bots.settings.internal = true` или через
 * `INTERNAL_TENANT_IDS` в env; список ниже оставлен для обратной совместимости.
 */
export const INTERNAL_TENANT_IDS: readonly string[] = [
  "b41a34cb-7944-441b-8f71-503184fc0f1f", // «Демо-тестер»: живые тесты пишут только сюда
];

/** UUID магазина на отдельном подключении Zernio по умолчанию (перекрывается ZERNIO_EDUCATIONAL_BOT_ID). */
export const DEFAULT_EDUCATIONAL_BOT_ID = "0bac1f86-5231-4e57-838d-2faa44d427e7";

export function isInternalTenant(
  id: string,
  settings?: { internal?: boolean } | null,
  envIds?: string,
): boolean {
  if (settings?.internal === true) return true;
  if (INTERNAL_TENANT_IDS.includes(id)) return true;
  if (envIds) {
    for (const part of envIds.split(",")) {
      if (part.trim() === id) return true;
    }
  }
  return false;
}
