import type { Vars } from "./types";

const VAR_RE = /\{([a-z][a-z0-9_]*)(?:\.([a-z][a-z0-9_]*))?\}/g;

/** Подставляет {var} и {var.field} из переменных разговора. Неизвестное оставляет пустым. */
export function render(template: string, vars: Vars): string {
  return template.replace(VAR_RE, (_m, name: string, field?: string) => {
    const v = vars[name];
    if (v === undefined || v === null) return "";
    if (typeof v === "object") {
      if (!field) return "";
      const f = v[field];
      return f === undefined || f === null ? "" : String(f);
    }
    return field ? "" : String(v);
  });
}
