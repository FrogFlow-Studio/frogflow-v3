import type { ConsultantTask } from "./tasks";

/**
 * Очередь менеджера: кто ждёт ответа и в каком порядке. BOVI, 23.12: в списке
 * сотня открытых передач, свежая покупка терялась среди сентябрьских. Чистые
 * функции: «Обзор» и «Задачи» показывают одно и то же.
 */

/** Старше трёх суток — «давние»: отвечать поздно, их разбирают отдельно. */
export const STALE_AFTER_MS = 3 * 24 * 3600_000;
/** Ждёт дольше — строка выделена. Столько же ждёт напоминание в Telegram. */
export const LATE_AFTER_MS = 2 * 3600_000;

/** С чем нельзя тянуть: покупка, опт, жалоба. Остальные причины — после них. */
const URGENT = new Set(["purchase", "wholesale", "complaint"]);

type Queued = Pick<ConsultantTask, "id" | "at" | "reason" | "done">;

export const isUrgent = (t: Pick<Queued, "reason">): boolean => URGENT.has(t.reason);
export const isStale = (t: Pick<Queued, "at">, now: Date): boolean =>
  now.getTime() - Date.parse(t.at) > STALE_AFTER_MS;

/**
 * Открытые задачи: `waiting` — сначала срочные, внутри дольше ждущие первыми;
 * `stale` — давние, свежие из них первыми.
 */
export function splitQueue<T extends Queued>(
  tasks: readonly T[],
  now: Date,
): { waiting: T[]; stale: T[] } {
  const open = tasks.filter((t) => !t.done);
  const byAge = (a: T, b: T) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id);
  return {
    waiting: open
      .filter((t) => !isStale(t, now))
      .sort((a, b) => Number(isUrgent(b)) - Number(isUrgent(a)) || byAge(a, b)),
    stale: open.filter((t) => isStale(t, now)).sort((a, b) => byAge(b, a)),
  };
}

/** Сколько ждёт: число и единица (подпись — в интерфейсе, на его языке). */
export function waited(at: string, now: Date): { n: number; unit: "min" | "h" | "d" } {
  const min = Math.max(1, Math.floor((now.getTime() - Date.parse(at)) / 60_000));
  if (min < 60) return { n: min, unit: "min" };
  const h = Math.floor(min / 60);
  return h < 48 ? { n: h, unit: "h" } : { n: Math.floor(h / 24), unit: "d" };
}

/** Телефон из контакта задачи («+7 701 111 22 33 · @nick») для ссылки tel:. */
export function phoneOf(contact: string | undefined): string | null {
  const hit = contact?.match(/\+?\d[\d\s()-]{8,}\d/)?.[0];
  if (!hit) return null;
  const digits = hit.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  // Казахстан и Россия: 8 701… набирают и как +7 701….
  if (digits.length === 11 && /^[78]/.test(digits)) return `+7${digits.slice(1)}`;
  if (digits.length === 10) return `+7${digits}`;
  return `+${digits}`;
}
