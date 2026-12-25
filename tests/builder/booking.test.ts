import { describe, expect, it } from "vitest";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

// Понедельник 09.11.2026, 09:00 по Алматы (UTC+5).
const NOW = () => new Date("2026-11-09T04:00:00Z");

function spec(): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Барбершоп", languages: ["ru"], defaultLanguage: "ru" },
    tables: {
      services: {
        label: { ru: "Услуги" },
        fields: {
          name: { type: "text", label: { ru: "Название" } },
          duration_min: { type: "number", label: { ru: "Минут" } },
        },
        rows: [
          { name: "Стрижка", duration_min: 60 },
          { name: "Борода", duration_min: 30 },
        ],
      },
      bookings: {
        label: { ru: "Записи" },
        fields: {
          date: { type: "date", label: { ru: "Дата" } },
          time: { type: "text", label: { ru: "Время" } },
        },
      },
    },
    start: "service",
    steps: {
      service: {
        type: "pick",
        text: { ru: "Услуга?" },
        from: "services",
        label: "name",
        saveAs: "service",
        next: "slot",
      },
      slot: {
        type: "block",
        block: "booking.slots",
        params: {
          service: "{service}",
          durationField: "duration_min",
          open: "10:00",
          close: "12:00",
          stepMinutes: 30,
          workDays: [1, 2, 3, 4, 5],
          daysAhead: 3,
          utcOffset: "+05:00",
        },
        next: "done",
        onFail: "sorry",
      },
      done: {
        type: "end",
        text: { ru: "Записали: {service.name}, {booking.date} в {booking.time}" },
      },
      sorry: { type: "end", text: { ru: "Напишите нам, подберём время." } },
    },
  };
}

const buttons = (ms: { buttons?: { text: string }[] }[]) =>
  ms.at(-1)?.buttons?.map((b) => b.text) ?? [];

describe("блок записи booking.slots", () => {
  it("показывает рабочие дни, свободное время и записывает", async () => {
    const chat = simChat(spec(), { now: NOW });
    await chat.command("start");
    const days = await chat.press("Стрижка");
    // пн 09.11, вт 10.11, ср 11.11: в понедельник ещё есть время (10:00 > 09:00 + час).
    expect(buttons(days)).toEqual(["09.11", "10.11", "11.11"]);
    const times = await chat.press("10.11");
    // Стрижка 60 минут в окне 10:00–12:00 с шагом 30.
    expect(buttons(times)).toEqual(["10:00", "10:30", "11:00", "← Другой день"]);
    const done = await chat.press("10:30");
    expect(done.map((m) => m.text)).toEqual(["Записали: Стрижка, 2026-11-10 в 10:30"]);
    const rows = await chat.store.listRows("bookings");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      date: "2026-11-10",
      time: "10:30",
      starts_at: "2026-11-10T05:30:00.000Z",
      duration_min: 60,
      service: "Стрижка",
      status: "booked",
    });
  });

  it("занятое время другому клиенту не показывается, а пересечения учитываются", async () => {
    const store = new MemoryStore({ services: spec().tables.services!.rows! });
    const a = simChat(spec(), { now: NOW, store, chatId: "a" });
    await a.command("start");
    await a.press("Стрижка");
    await a.press("10.11");
    await a.press("10:30"); // занимает 10:30 и 11:00

    const b = simChat(spec(), { now: NOW, store, chatId: "b" });
    await b.command("start");
    await b.press("Борода");
    // Борода 30 минут: свободны 10:00 и 11:30.
    expect(buttons(await b.press("10.11"))).toEqual(["10:00", "11:30", "← Другой день"]);
  });

  it("двое жмут одно время одновременно: записывается один, второму предлагают другое", async () => {
    const store = new MemoryStore({ services: spec().tables.services!.rows! });
    const a = simChat(spec(), { now: NOW, store, chatId: "a" });
    const b = simChat(spec(), { now: NOW, store, chatId: "b" });
    for (const c of [a, b]) {
      await c.command("start");
      await c.press("Стрижка");
      await c.press("10.11");
    }
    const [ra, rb] = await Promise.all([a.press("10:00"), b.press("10:00")]);
    const all = [...ra, ...rb].map((m) => m.text);
    expect(all.filter((t) => t.startsWith("Записали"))).toHaveLength(1);
    expect(all.filter((t) => t.startsWith("Это время только что заняли"))).toHaveLength(1);
    expect(await store.listRows("bookings")).toHaveLength(1);
  });

  it("подделанное нажатие на время вне графика не записывает", async () => {
    const chat = simChat(spec(), { now: NOW });
    await chat.command("start");
    await chat.press("Стрижка");
    await chat.press("10.11");
    const out = await chat.pressData("b:slot:t:2026-11-10:2300");
    expect(out[0]?.text).toContain("только что заняли");
    expect(await chat.store.listRows("bookings")).toEqual([]);
  });

  it("выходные не показываются, прошедшее время сегодня не показывается", async () => {
    // Пятница 13.11.2026, 10:40 по Алматы.
    const chat = simChat(spec(), { now: () => new Date("2026-11-13T05:40:00Z") });
    await chat.command("start");
    const days = await chat.press("Борода");
    // Сегодня самое раннее 11:40, а последнее время для бороды 11:30 → сегодня пусто; сб и вс выходные.
    expect(buttons(days)).toEqual(["16.11", "17.11", "18.11"]);
  });

  it("нет свободного времени → шаг onFail", async () => {
    const s = spec();
    (s.steps.slot as { params: Record<string, unknown> }).params.workDays = [];
    const chat = simChat(s, { now: NOW });
    await chat.command("start");
    const out = await chat.press("Стрижка");
    expect(out.map((m) => m.text)).toEqual([
      "В ближайшие дни свободного времени нет.",
      "Напишите нам, подберём время.",
    ]);
  });

  it("кнопка «другой день» возвращает к дням", async () => {
    const chat = simChat(spec(), { now: NOW });
    await chat.command("start");
    await chat.press("Стрижка");
    await chat.press("10.11");
    expect(buttons(await chat.press("← Другой день"))).toEqual(["09.11", "10.11", "11.11"]);
  });
});

function calendarSpec(): BotSpec {
  const s = spec();
  const slot = s.steps.slot as { params: Record<string, unknown> };
  slot.params = { ...slot.params, calendar: true };
  return s;
}

describe("запись в календаре внутри чата", () => {
  it("бот открывает календарь, гость выбирает день и время, бот записывает", async () => {
    const chat = simChat(calendarSpec(), { now: NOW });
    await chat.command("start");
    const open = await chat.press("Стрижка");
    expect(open.at(-1)?.request).toMatchObject({
      kind: "web_app",
      text: "📅 Открыть календарь",
      url: "https://app.test/app/sim/book?lang=ru",
    });
    const done = await chat.event({
      kind: "web_app",
      data: JSON.stringify({ date: "2026-11-10", time: "10:30" }),
    });
    expect(done.map((m) => m.text)).toEqual(["Записали: Стрижка, 2026-11-10 в 10:30"]);
    expect(await chat.store.listRows("bookings")).toHaveLength(1);
  });

  it("календарь видит те же свободные дни и время, что и кнопки", async () => {
    const { bookingFreeDays } = await import("@/core/builder/engine/blocks/booking");
    const store = new MemoryStore({ services: spec().tables.services!.rows! });
    const a = simChat(spec(), { now: NOW, store, chatId: "a" });
    await a.command("start");
    await a.press("Стрижка");
    await a.press("10.11");
    await a.press("10:30");
    const days = await bookingFreeDays({
      params: (calendarSpec().steps.slot as { params: Record<string, unknown> }).params,
      conv: { chatId: "b", lang: "ru", vars: { service: { name: "Борода", duration_min: 30 } } },
      store,
      now: NOW(),
      appBase: "https://app.test",
    } as never);
    expect(days.find((d) => d.date === "2026-11-10")?.times).toEqual(["10:00", "11:30"]);
    expect(days.map((d) => d.date)).toEqual(["2026-11-09", "2026-11-10", "2026-11-11"]);
  });

  it("занятое время из календаря не записывает дважды: второму календарь открывается снова", async () => {
    const store = new MemoryStore({ services: spec().tables.services!.rows! });
    const pick = JSON.stringify({ date: "2026-11-10", time: "10:30" });
    const a = simChat(calendarSpec(), { now: NOW, store, chatId: "a" });
    const b = simChat(calendarSpec(), { now: NOW, store, chatId: "b" });
    for (const c of [a, b]) {
      await c.command("start");
      await c.press("Стрижка");
    }
    await a.event({ kind: "web_app", data: pick });
    const second = await b.event({ kind: "web_app", data: pick });
    expect(second.at(-1)?.text).toContain("Это время только что заняли");
    expect(second.at(-1)?.request?.kind).toBe("web_app");
    expect(await store.listRows("bookings")).toHaveLength(1);
  });

  it("испорченный ответ календаря ничего не записывает", async () => {
    const chat = simChat(calendarSpec(), { now: NOW });
    await chat.command("start");
    await chat.press("Стрижка");
    const again = await chat.event({ kind: "web_app", data: "{oops" });
    expect(again.at(-1)?.request?.kind).toBe("web_app");
    expect(await chat.store.listRows("bookings")).toHaveLength(0);
  });
});

describe("календарь в пробном телефоне", () => {
  it("телефон показывает свободное время и записывает по выбору", async () => {
    const { phoneSession } = await import("@/core/builder/sim/phone");
    const s = calendarSpec();
    s.start = "slot";
    const slot = s.steps.slot as { params: Record<string, unknown> };
    delete slot.params.service;
    s.steps.done = { type: "end", text: { ru: "Записали: {booking.date} в {booking.time}" } };
    const phone = phoneSession(s, { lang: "ru", now: NOW() });
    await phone.start();
    expect(phone.waits()).toBe("calendar");
    const days = await phone.calendar();
    expect(days[0]).toEqual({ date: "2026-11-09", times: ["10:00", "10:30", "11:00"] });
    const lines = await phone.pickSlot("2026-11-10", "10:30");
    expect(lines.at(-1)).toMatchObject({
      from: "bot",
      msg: { text: "Записали: 2026-11-10 в 10:30" },
    });
  });
});
