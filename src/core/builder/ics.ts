/** Записи клиентов в чужом календаре: лента iCalendar и ссылка «добавить себе». */

export interface CalendarEvent {
  id: string;
  /** ISO-время начала. */
  at: string;
  minutes: number;
  title: string;
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const end = (e: Pick<CalendarEvent, "at" | "minutes">) =>
  new Date(Date.parse(e.at) + e.minutes * 60_000);
// Спецзнаки iCalendar и переводы строк: иначе имя клиента сломало бы всю ленту.
const escape = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n|\r/g, "\\n");

/** Строка ленты не длиннее 75 байт: продолжение начинается с пробела. */
function fold(line: string): string {
  const out: string[] = [];
  let now = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > 74) {
      out.push(now);
      now = " ";
      size = 1;
    }
    now += ch;
    size += n;
  }
  return [...out, now].join("\r\n");
}

export function calendarFeed(name: string, events: CalendarEvent[], now: Date): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FrogFlow//Bot//RU",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escape(name)}`,
    ...events.flatMap((e) => [
      "BEGIN:VEVENT",
      `UID:${escape(e.id)}@frogflow`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(new Date(e.at))}`,
      `DTEND:${stamp(end(e))}`,
      `SUMMARY:${escape(e.title)}`,
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** Страница Google Календаря с готовой записью: клиенту остаётся нажать «Сохранить». */
export const addToCalendarUrl = (e: Omit<CalendarEvent, "id">): string =>
  `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${stamp(new Date(e.at))}/${stamp(end(e))}`,
  })}`;
