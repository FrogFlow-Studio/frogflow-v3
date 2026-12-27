/** Выходные и перерывы, которые владелец пишет словами. Читает и движок, и экран настроек. */
export type DayRange = [from: string, to: string];

/** "10:30" → 630; неразборчивое → d. */
export const hm = (v: unknown, d: number): number => {
  const m = typeof v === "string" ? /^(\d{1,2}):(\d{2})$/.exec(v) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : d;
};

const iso = (s: string): string | null => {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  const d = m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : s;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00Z`) : NaN;
  return Number.isFinite(at) && new Date(at).toISOString().startsWith(d) ? d : null;
};

/** Выходные из текста: дни и промежутки через запятую. Непонятное пропускает. */
export function daysOffOf(raw: unknown): DayRange[] {
  return String(raw ?? "")
    .split(/[,;\n]/)
    .flatMap((part): DayRange[] => {
      const s = part.trim();
      const one = iso(s);
      if (one) return [[one, one]];
      const m = /^(\S+?)\s*(?:-|–|—|\.\.|\s)\s*(\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{2}-\d{2})$/.exec(
        s,
      );
      const [from, to] = [m && iso(m[1]!), m && iso(m[2]!)];
      return from && to && from <= to ? [[from, to]] : [];
    });
}

/** Перерывы из текста «13:00-14:00, 16:00-16:15», в минутах от полуночи. */
export function breaksOf(raw: unknown): Array<[number, number]> {
  return String(raw ?? "")
    .split(/[,;\n]/)
    .flatMap((part): Array<[number, number]> => {
      const m = /^\s*(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})\s*$/.exec(part);
      const [from, to] = [hm(m?.[1], -1), hm(m?.[2], -1)];
      return from >= 0 && to > from && to <= 1440 ? [[from, to]] : [];
    });
}
