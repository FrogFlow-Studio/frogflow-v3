import { describe, expect, it } from "vitest";
import type { BotSpec } from "@/core/builder/spec";
import { createEngine } from "@/core/builder/engine";
import { MemoryOutbox, MemoryStore, simChat } from "./sim";

function spec(): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Клиника", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "ask_date",
    commands: { cancel: "cancel" },
    steps: {
      ask_date: {
        type: "ask",
        text: { ru: "Дата приёма?" },
        input: "date",
        saveAs: "visit",
        next: "remind",
      },
      remind: {
        type: "schedule",
        at: "{visit}T09:00:00+05:00",
        offsetMinutes: -24 * 60,
        run: "reminder",
        key: "visit",
        next: "ok",
      },
      ok: { type: "end", text: { ru: "Записали на {visit}." } },
      reminder: {
        type: "message",
        text: { ru: "Напоминаем: завтра приём в 09:00." },
        buttons: [{ text: { ru: "Отменить" }, go: "cancel" }],
      },
      cancel: { type: "unschedule", key: "visit", next: "cancelled" },
      cancelled: { type: "end", text: { ru: "Запись отменена." } },
    },
  };
}

function clock(iso: string) {
  let t = new Date(iso);
  return { now: () => t, set: (v: string) => (t = new Date(v)) };
}

describe("отложенные шаги: напоминания", () => {
  it("напоминание приходит за сутки и ровно один раз", async () => {
    const c = clock("2026-11-09T04:00:00Z");
    const chat = simChat(spec(), { now: c.now });
    await chat.command("start");
    await chat.send("12.11.2026");
    expect(await chat.runJobs()).toEqual([]); // рано
    c.set("2026-11-11T04:00:00Z"); // 11.11 09:00 по Алматы
    expect((await chat.runJobs()).map((m) => m.text)).toEqual([
      "Напоминаем: завтра приём в 09:00.",
    ]);
    expect(await chat.runJobs()).toEqual([]);
  });

  it("кнопка в напоминании работает и отменяет задачу", async () => {
    const c = clock("2026-11-09T04:00:00Z");
    const chat = simChat(spec(), { now: c.now });
    await chat.command("start");
    await chat.send("12.11.2026");
    expect(chat.store.jobs.size).toBe(1);
    expect((await chat.command("cancel")).map((m) => m.text)).toEqual(["Запись отменена."]);
    expect(chat.store.jobs.size).toBe(0);
    c.set("2026-11-11T05:00:00Z");
    expect(await chat.runJobs()).toEqual([]);
  });

  it("перенос даты заменяет напоминание, а не добавляет второе", async () => {
    const c = clock("2026-11-09T04:00:00Z");
    const chat = simChat(spec(), { now: c.now });
    await chat.command("start");
    await chat.send("12.11.2026");
    await chat.command("start");
    await chat.send("20.11.2026");
    expect([...chat.store.jobs.values()].map((j) => j.at)).toEqual(["2026-11-19T04:00:00.000Z"]);
  });

  it("если до приёма меньше суток, напоминание не планируется", async () => {
    const chat = simChat(spec(), { now: () => new Date("2026-11-09T10:00:00Z") });
    await chat.command("start");
    await chat.send("10.11.2026");
    expect(chat.store.jobs.size).toBe(0);
  });

  it("два параллельных запуска задач не шлют напоминание дважды", async () => {
    let t = new Date("2026-11-09T04:00:00Z");
    const s = spec();
    const store = new MemoryStore();
    const outbox = new MemoryOutbox();
    const engine = createEngine({ spec: s, store, outbox, now: () => t });
    await engine.handle({ kind: "command", chatId: "1", command: "start" });
    await engine.handle({ kind: "text", chatId: "1", text: "12.11.2026" });
    t = new Date("2026-11-11T04:30:00Z");
    await Promise.all([engine.runDueJobs(), engine.runDueJobs()]);
    expect(outbox.sent.filter((m) => m.text.startsWith("Напоминаем"))).toHaveLength(1);
  });

  it("напоминание не сбивает текущий вопрос", async () => {
    const c = clock("2026-11-09T04:00:00Z");
    const s = spec();
    s.steps.reminder = {
      type: "message",
      text: { ru: "Напоминаем о приёме." },
      next: "done_reminder",
    };
    s.steps.done_reminder = { type: "end" };
    const chat = simChat(s, { now: c.now });
    await chat.command("start");
    await chat.send("12.11.2026");
    await chat.command("start"); // снова спрашивает дату
    c.set("2026-11-11T05:00:00Z");
    expect((await chat.runJobs()).map((m) => m.text)).toEqual(["Напоминаем о приёме."]);
    // Бот всё ещё ждёт дату.
    expect((await chat.send("25.11.2026")).map((m) => m.text)).toEqual(["Записали на 25.11.2026."]);
  });
});
