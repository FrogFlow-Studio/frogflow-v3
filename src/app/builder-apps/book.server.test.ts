import { describe, expect, it, vi } from "vitest";
import { simChat } from "@/core/builder/sim/chat";
import { MemoryStore } from "@/core/builder/sim/memory";
import type { BotSpec } from "@/core/builder/spec";
import { signInitData } from "@/core/storefront/init-data";
import type { TenantContext } from "@/core/tenant/resolve.server";

const h = vi.hoisted(() => ({ store: null as unknown, spec: null as unknown }));
vi.mock("@/core/builder/store.server", () => ({ builderStore: () => h.store }));
vi.mock("@/core/builder/live.server", () => ({ loadSpec: async () => h.spec }));

const { bookLayout } = await import("./book.server");

const TOKEN = "123:TEST";
// Понедельник 09.11.2026, 09:00 по Алматы.
const NOW = new Date("2026-11-09T04:00:00Z");
const ru = (s: string) => ({ ru: s });

function spec(calendar = true): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Салон", languages: ["ru"], defaultLanguage: "ru" },
    tables: {
      bookings: { label: ru("Записи"), fields: { date: { type: "date", label: ru("Дата") } } },
    },
    start: "hello",
    steps: {
      hello: {
        type: "message",
        text: ru("Привет"),
        buttons: [{ text: ru("Записаться"), go: "slot" }],
      },
      slot: {
        type: "block",
        block: "booking.slots",
        params: {
          open: "10:00",
          close: "12:00",
          workDays: [1, 2, 3, 4, 5],
          daysAhead: 2,
          utcOffset: "+05:00",
          calendar,
        },
        next: "done",
        onFail: "done",
      },
      done: { type: "end", text: ru("Готово") },
    },
  } as BotSpec;
}

async function setup(o: { calendar?: boolean; settings?: Record<string, unknown> } = {}) {
  const store = new MemoryStore();
  h.store = store;
  h.spec = spec(o.calendar ?? true);
  const chat = simChat(h.spec as BotSpec, { store, chatId: "42", now: () => NOW });
  await chat.command("start");
  await chat.press("Записаться");
  const ctx = {
    tenant: {
      id: "b",
      settings: { served_by: "v2", builder_on: true, builder: { live_version: 1 }, ...o.settings },
      telegramTokenEnc: "enc",
    },
    secrets: { telegramToken: () => TOKEN },
  } as unknown as TenantContext;
  return { ctx, store };
}
const initData = (id: number) =>
  signInitData(
    { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id }) },
    TOKEN,
  );

describe("календарь записи в приложении внутри чата", () => {
  it("свободные дни и время по шагу, на котором стоит гость", async () => {
    const { ctx } = await setup();
    const r = await bookLayout(ctx, initData(42), NOW);
    expect(r).toEqual({
      ok: true,
      days: [
        { date: "2026-11-09", times: ["10:00", "10:30", "11:00"] },
        { date: "2026-11-10", times: ["10:00", "10:30", "11:00"] },
      ],
    });
  });

  it("гость не на шаге календаря — расписания не видно", async () => {
    const { ctx } = await setup({ calendar: false });
    expect(await bookLayout(ctx, initData(42), NOW)).toEqual({ ok: false, reason: "unknown" });
    const other = await setup();
    expect(await bookLayout(other.ctx, initData(7), NOW)).toEqual({ ok: false, reason: "unknown" });
  });

  it("без подписи Telegram, у клиента прежней платформы и у незапущенного бота календаря нет", async () => {
    const { ctx } = await setup();
    expect(await bookLayout(ctx, "user=%7B%22id%22%3A42%7D&hash=bad", NOW)).toMatchObject({
      ok: false,
      reason: "auth",
    });
    const v1 = await setup({ settings: { served_by: "v1" } });
    expect(await bookLayout(v1.ctx, initData(42), NOW)).toEqual({ ok: false, reason: "off" });
    const off = await setup({ settings: { builder: {} } });
    expect(await bookLayout(off.ctx, initData(42), NOW)).toEqual({ ok: false, reason: "off" });
  });
});
