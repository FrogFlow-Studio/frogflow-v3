/** НТИН без базы: формат и ключ настройки (читает и карточка товара в браузере). */
export const NTIN_PREFIX = "ntin:";
export const ntinKey = (productId: string) => `${NTIN_PREFIX}${productId}`;

/**
 * НТИН — 13 цифр; у товаров со штрихкодом GTIN вместо него идёт сам GTIN
 * (8, 12, 13 или 14 цифр). Пробелы и дефисы не мешают. null — пусто или не
 * похоже на код.
 */
export function normalizeNtin(raw: string | null | undefined): string | null {
  const d = (raw ?? "").replace(/[\s-]/g, "");
  return /^\d{8,14}$/.test(d) ? d : null;
}
