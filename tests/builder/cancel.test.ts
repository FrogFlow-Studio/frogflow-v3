import { describe, expect, it } from "vitest";
import type { BotSpec } from "@/core/builder/spec";
import { validateSpec } from "@/core/builder/spec/validate";
import { simChat } from "./sim";

const ru = (s: string) => ({ ru: s });
/** Четверг, 10:00 в Алматы. */
const NOW = new Date("2026-11-05T05:00:00Z");

const spec = (): BotSpec => ({
  specVersion: 1,
  bot: { name: "Салон", languages: ["ru"], defaultLanguage: "ru" },
  tables: {},
  start: "hello",
  steps: {
    hello: {
      type: "message",
      text: ru("Здравствуйте"),
      buttons: [
        { text: ru("Записаться"), go: "slot" },
        { text: ru("Мои записи"), go: "mine" },
      ],
    },
    slot: {
      type: "block",
      block: "booking.slots",
      params: { open: "12:00", close: "14:00", stepMinutes: 60, utcOffset: "+05:00" },
      next: "later",
    },
    later: {
      type: "schedule",
      at: "{booking.starts_at}",
      offsetMinutes: -60,
      run: "remind",
      next: "done",
    },
    remind: { type: "end", text: ru("Ждём вас в {booking.time}") },
    done: { type: "end", text: ru("Вы записаны на {booking.time}") },
    mine: { type: "block", block: "booking.mine", next: "hello" },
  },
});

async function booked(time: string, now = () => NOW) {
  const chat = simChat(spec(), { now, userName: "Аля" });
  await chat.command("start");
  await book(chat, time);
  return chat;
}
async function book(chat: ReturnType<typeof simChat>, time: string) {
  await chat.press("Записаться");
  await chat.press("05.11");
  return chat.press(time);
}
const freeTimes = async (chat: ReturnType<typeof simChat>) => {
  await chat.command("start");
  await chat.press("Записаться");
  const out = await chat.press("05.11");
  return out
    .at(-1)!
    .buttons!.map((b) => b.text)
    .filter((x) => /^\d\d:/.test(x));
};
const row = async (chat: ReturnType<typeof simChat>, i = 0) =>
  (await chat.store.listRows("bookings"))[i]!;

describe("отмена записи", () => {
  it("описание с блоком «Мои записи» верное", () => {
    expect(validateSpec(spec()).issues).toEqual([]);
  });

  it("клиент отменяет сам: время снова свободно, напоминания нет, продавец знает", async () => {
    const chat = await booked("12:00");
    await chat.command("start");
    const list = await chat.press("Мои записи");
    expect(list[0]!.buttons!.map((b) => b.text)).toEqual(["05.11, 12:00", "Назад"]);
    await chat.press("05.11, 12:00");
    const out = await chat.press("Да, отменить");
    expect(out[0]!.text).toContain("отменена");
    expect((await row(chat)).status).toBe("cancelled");
    expect(chat.outbox.ownerMessages.at(-1)!.text).toContain("отменил запись 05.11, 12:00");
    expect(await chat.engine.runDueJobs()).toBe(0);
    expect(await chat.store.dueJobs("2027-01-01T00:00:00Z", 10)).toEqual([]);
    expect(await freeTimes(chat)).toEqual(["12:00", "13:00"]);
  });

  it("отмена одной записи не трогает вторую и её напоминание", async () => {
    const chat = await booked("12:00");
    await chat.command("start");
    await book(chat, "13:00");
    const id = String((await row(chat)).id);
    expect(await chat.engine.ownerAction(`own:cancel:${id}`, "777")).toContain("отменена");
    expect((await chat.store.listRows("bookings")).map((r) => r.status)).toEqual([
      "cancelled",
      "booked",
    ]);
    expect(await chat.store.dueJobs("2027-01-01T00:00:00Z", 10)).toHaveLength(1);
  });

  it("продавец отменяет: клиент узнаёт, повторное нажатие ничего не шлёт", async () => {
    const chat = await booked("12:00");
    const id = String((await row(chat)).id);
    const before = chat.outbox.sent.length;
    await chat.engine.ownerAction(`own:cancel:${id}`, "777");
    expect(chat.outbox.sent.slice(before).map((m) => m.text)).toEqual([
      expect.stringContaining("05.11, 12:00"),
    ]);
    expect(await chat.engine.ownerAction(`own:cancel:${id}`, "777")).toContain("уже");
    expect(chat.outbox.sent).toHaveLength(before + 1);
    expect(await freeTimes(chat)).toEqual(["12:00", "13:00"]);
  });

  it("после отмены время занял другой: повторная отмена его не освобождает", async () => {
    const chat = await booked("12:00");
    const id = String((await row(chat)).id);
    await chat.engine.ownerAction(`own:cancel:${id}`, "777");
    const other = simChat(spec(), { now: () => NOW, store: chat.store, chatId: "2002" });
    await other.command("start");
    await book(other, "12:00");
    await chat.engine.ownerAction(`own:cancel:${id}`, "777");
    expect(await freeTimes(chat)).toEqual(["13:00"]);
  });

  it("прошедшая запись не показывается и не отменяется", async () => {
    let now = NOW;
    const chat = await booked("12:00", () => now);
    const id = String((await row(chat)).id);
    now = new Date("2026-11-06T05:00:00Z");
    await chat.command("start");
    expect((await chat.press("Мои записи"))[0]!.text).toContain("нет");
    expect(await chat.engine.ownerAction(`own:cancel:${id}`, "777")).toContain("прошла");
    expect((await row(chat)).status).toBe("booked");
  });

  it("второй раз своё же время не записывается, в строке видно, кто записан", async () => {
    const chat = simChat(spec(), { now: () => NOW, userName: "Аля" });
    await chat.command("start");
    await chat.press("Записаться");
    const times = (await chat.press("05.11")).at(-1)!.buttons!;
    const noon = times.find((b) => b.text === "12:00")!.data!;
    await chat.press("12:00");
    await chat.command("start");
    await chat.press("Записаться");
    const out = await chat.event({ kind: "callback", data: noon });
    expect(out[0]!.text).toContain("заняли");
    expect(await chat.store.listRows("bookings")).toHaveLength(1);
    expect((await row(chat)).client).toBe("Аля");
  });
});
