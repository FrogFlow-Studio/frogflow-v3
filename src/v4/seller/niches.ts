/**
 * Шаблон примера под нишу продавца. Консультант без продаж пример не публикует;
 * пока выключен — покупатель его не видит.
 */
export const NICHES = ["courses", "study", "beauty", "3d"] as const;
const EXAMPLES: Record<(typeof NICHES)[number], string> = {
  courses: "Пример курса",
  study: "Пример учебника",
  beauty: "Пример ухода",
  "3d": "Пример модели",
};

export function publishNiche(input: { sells: boolean; niche: (typeof NICHES)[number] }): {
  ok: boolean;
  title: string | null;
  visible: false;
} {
  if (!input.sells) return { ok: false, title: null, visible: false };
  return { ok: true, title: EXAMPLES[input.niche], visible: false };
}
