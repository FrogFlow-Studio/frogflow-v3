import type { Vars } from "./types";

/** {var}, {var.поле} и {var|если пусто}. */
export const TEMPLATE_RE = /\{([a-z][a-z0-9_]*)(?:\.([a-z][a-z0-9_]*))?(?:\|([^{}]*))?\}/g;

/**
 * Подставляет переменные разговора. Неизвестное и пустое заменяет запасным текстом после «|»,
 * а без него оставляет пустым. safe обрабатывает подставленное значение (но не запасной текст).
 */
export function render(
  template: string,
  vars: Vars,
  safe: (value: string) => string = (v) => v,
): string {
  return template.replace(TEMPLATE_RE, (_m, name: string, field?: string, spare?: string) => {
    const v = vars[name];
    const value =
      typeof v === "object" && v !== null ? (field ? v[field] : undefined) : field ? undefined : v;
    const said = value === undefined || value === null ? "" : String(value);
    return said.trim() ? safe(said) : (spare ?? said);
  });
}
