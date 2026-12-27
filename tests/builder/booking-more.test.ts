import { describe, expect, it } from "vitest";
import { checkSpec } from "@/core/builder/check";
import { daysOffOf } from "@/core/builder/engine/blocks/booking";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

const ru = (s: string) => ({ ru: s });
/** Четверг, 10:00 в Алматы. */
const START = new Date("2026-11-05T05:00:00Z");

const spec = (params: Record<string, unknown> = {}): BotSpec => ({
  specVersion: 1,
  bot: { name: "Салон", languages: ["ru"], defaultLanguage: "ru" },
  tables: {
    masters: {
      label: ru("Мастера"),
      fields: {
        name: { type: "text", label: ru("Имя") },
        off: { type: "text", label: ru("Отпуск") },
      },
      rows: [
        { name: "Аля", off: "05.11.2026 - 06.11.2026" },
        { name: "Дана", off: null },
      ],
    },
  },
  start: "who",
  steps: {
    who: {
      type: "pick",
      text: ru("К кому?"),
      from: "masters",
      label: "name",
      saveAs: "master",
      next: "slot",
    },
    slot: {
      type: "block",
      block: "booking.slots",
      params: {
        resource: "{master.name}",
        open: "12:00",
        close: "15:00",
        stepMinutes: 60,
        utcOffset: "+05:00",
        daysAhead: 3,
        daysOffField: "off",
        ...params,
      },
      next: "later",
    },
    later: {
      type: "schedule",
      at: "{booking.starts_at}",
      offsetMinutes: -60,
      run: "remind",
      next: "done",
    },
    remind: { type: "end", text: ru("Ждём вас {booking.date} в {booking.time}") },
    done: { type: "end", text: ru("Записаны на {booking.time}") },
    mine: { type: "block", block: "booking.mine", next: "bye" },
    bye: { type: "end" },
  },
  commands: { mine: "mine" },
});
const store = () => new MemoryStore({ masters: spec().tables.masters!.rows! });
const labels = (m: { buttons?: Array<{ text: string }> } | undefined) =>
  (m?.buttons ?? []).map((b) => b.text);

describe("перерывы, выходные и мастера", () => {
  it("описание проходит проверку", () =>
    expect(
      checkSpec(spec({ breaks: "13:00-14:00", daysOff: "31.12.2026", waitlist: true })),
    ).toMatchObject({ ok: true }));

  it("читает даты через запятую, промежутки и отдельные дни", () => {
    expect(daysOffOf("31.12.2026, 01.01.2027 - 08.01.2027,2027-03-08, ерунда")).toEqual([
      ["2026-12-31", "2026-12-31"],
      ["2027-01-01", "2027-01-08"],
      ["2027-03-08", "2027-03-08"],
    ]);
  });

  it("обед не предлагает, у мастера в отпуске его дней нет, у другого есть", async () => {
    const s = store();
    const chat = simChat(spec({ breaks: "13:00-14:00", daysOff: "07.11.2026" }), {
      store: s,
      now: () => START,
    });
    await chat.command("start");
    expect(labels((await chat.press("Аля"))[0])).toEqual(["09.11", "10.11", "11.11"]);
    await chat.command("start");
    const days = await chat.press("Дана");
    expect(labels(days[0])).toEqual(["05.11", "06.11", "09.11"]);
    expect(labels((await chat.press("05.11"))[0])).toEqual(["12:00", "14:00", "← Другой день"]);
  });

  it("один час у разных мастеров не мешает друг другу", async () => {
    const s = store();
    for (const [id, who] of [
      ["1", "Аля"],
      ["2", "Дана"],
    ] as const) {
      const chat = simChat(spec(), { store: s, chatId: id, now: () => START });
      await chat.command("start");
      await chat.press(who);
      await chat.press("07.11");
      expect((await chat.press("12:00"))[0]!.text).toBe("Записаны на 12:00");
    }
  });
});

describe("перенос записи", () => {
  it("новое время занято, старое свободно, напоминание едет следом, продавец знает", async () => {
    let now = START;
    const s = store();
    const chat = simChat(spec(), { store: s, now: () => now, userName: "Ира" });
    await chat.command("start");
    await chat.press("Дана");
    await chat.press("06.11");
    await chat.press("12:00");
    await chat.command("mine");
    await chat.press("06.11, 12:00");
    await chat.press("Перенести");
    await chat.press("07.11");
    const done = await chat.press("14:00");
    expect(done[0]!.text).toBe("Запись перенесена: 07.11, 14:00.");
    expect([...s.claims.keys()].filter((k) => k.startsWith("booking:"))).toEqual([
      "booking:Дана:2026-11-07T14:00",
    ]);
    const rows = await s.listRows("bookings");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: "2026-11-07", time: "14:00", status: "booked" });
    expect(chat.outbox.ownerNotes.at(-1)).toMatch(/06\.11, 12:00.*07\.11, 14:00/);

    now = new Date("2026-11-06T06:30:00Z");
    expect(await chat.engine.runDueJobs()).toBe(0);
    now = new Date("2026-11-07T08:01:00Z");
    await chat.engine.runDueJobs();
    expect(chat.outbox.sent.at(-1)!.text).toBe("Ждём вас 2026-11-07 в 14:00");
  });
});

describe("лист ожидания", () => {
  it("освободилось время: ждущий узнаёт один раз и попадает сразу к своему мастеру", async () => {
    const s = store();
    let now = START;
    const one = spec({ waitlist: true, daysAhead: 1, open: "12:00", close: "13:00" });
    const mk = (id: string) => simChat(one, { store: s, chatId: id, now: () => now });
    const [a, b] = [mk("1"), mk("2")];
    await a.command("start");
    await a.press("Дана");
    await a.press("05.11");
    await a.press("12:00");
    await b.command("start");
    const days = await b.press("Дана");
    expect(labels(days[0])).toContain("Сообщить, если освободится раньше");
    await b.press("Сообщить, если освободится раньше");
    await b.command("start");

    await a.command("mine");
    await a.press("05.11, 12:00");
    await a.press("Да, отменить");
    now = new Date(START.getTime() + 60_000);
    await b.engine.runDueJobs();
    const said = b.outbox.sent.at(-1)!;
    expect(said.text).toContain("Освободилось время");
    const count = b.outbox.sent.length;
    await b.engine.runDueJobs();
    expect(b.outbox.sent).toHaveLength(count);
    expect(labels((await b.press("Выбрать время"))[0])).toContain("05.11");
  });
});
