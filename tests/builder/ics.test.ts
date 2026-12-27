import { describe, expect, it } from "vitest";
import { addToCalendarUrl, calendarFeed } from "@/core/builder/ics";

const now = new Date("2026-12-27T05:00:00Z");
const one = { id: "b1", at: "2026-12-28T05:30:00.000Z", minutes: 45, title: "Стрижка, Аля" };

describe("записи в чужом календаре", () => {
  it("время в UTC, конец по длительности, строки через CRLF", () => {
    const lines = calendarFeed("Студия", [one], now).split("\r\n");
    expect(lines).toContain("DTSTART:20261228T053000Z");
    expect(lines).toContain("DTEND:20261228T061500Z");
    expect(lines).toContain("UID:b1@frogflow");
    expect(lines.at(-1)).toBe("");
  });

  it("имя клиента со спецзнаками не ломает ленту, длинная строка перенесена", () => {
    const title = `Аля; BEGIN:VEVENT\nEND:VCALENDAR, ${"щ".repeat(80)}`;
    const feed = calendarFeed("С", [{ ...one, title }], now);
    expect(feed.match(/^BEGIN:VEVENT/gm)).toHaveLength(1);
    expect(feed.match(/^END:VCALENDAR/gm)).toHaveLength(1);
    for (const line of feed.split("\r\n"))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    // Склеенная обратно строка — та же самая.
    expect(feed.replaceAll("\r\n ", "")).toContain(`\\, ${"щ".repeat(80)}`);
  });

  it("ссылка для клиента открывает готовую запись", () => {
    const u = new URL(addToCalendarUrl(one));
    expect(u.searchParams.get("dates")).toBe("20261228T053000Z/20261228T061500Z");
    expect(u.searchParams.get("text")).toBe("Стрижка, Аля");
  });
});
