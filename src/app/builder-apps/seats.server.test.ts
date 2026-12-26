import { describe, expect, it, vi } from "vitest";
import { MemoryStore } from "@/core/builder/sim/memory";
import type { BotSpec } from "@/core/builder/spec";
import { signInitData } from "@/core/storefront/init-data";
import type { TenantContext } from "@/core/tenant/resolve.server";

const h = vi.hoisted(() => ({ store: null as unknown, spec: null as unknown }));
vi.mock("@/core/builder/store.server", () => ({ builderStore: () => h.store }));
vi.mock("@/core/builder/live.server", () => ({ loadSpec: async () => h.spec }));

const { seatsLayout, seatStep } = await import("./seats.server");

const TOKEN = "123:TEST";
const ru = (s: string) => ({ ru: s });
const spec = {
  specVersion: 1,
  bot: { name: "Концерт", languages: ["ru"], defaultLanguage: "ru" },
  tables: {},
  start: "pick",
  steps: {
    pick: {
      type: "block",
      block: "seats.pick",
      params: { price: "price", group: "row", event: "Суббота" },
      next: "end",
    },
    end: { type: "end", text: ru("Ок") },
  },
} as unknown as BotSpec;
const q = { table: "seats", label: "seat", price: "price", group: "row", ns: "суббота" };

function setup(settings: Record<string, unknown> = {}) {
  const store = new MemoryStore({
    seats: [
      { seat: "А1", row: "А", price: 5000 },
      { seat: "А2", row: "А", price: 5000 },
      { seat: "Б1", row: "Б", price: 3000 },
    ],
    requests: [{ name: "Аружан", phone: "+77010000000" }],
  });
  h.store = store;
  h.spec = spec;
  const ctx = {
    tenant: {
      id: "b",
      settings: { served_by: "v2", builder_on: true, builder: { live_version: 1 }, ...settings },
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

describe("схема мест «Своего бота»", () => {
  it("места, ряды, цены и занятые; своя бронь не считается занятой", async () => {
    const { ctx, store } = setup();
    await store.claim("seat:суббота:А1", "5");
    await store.claim("seat:суббота:А2", "7");
    await store.commit({
      conv: {
        chatId: "7",
        lang: "ru",
        waiting: "pick",
        mode: "bot",
        vars: { _hold: JSON.stringify([{ ns: "суббота", seats: ["А2"], state: "pick" }]) },
        rev: 1,
      },
      expectedRev: null,
      rows: [],
      updates: [],
      jobs: [],
    });
    expect(await seatsLayout(ctx, initData(7), q)).toEqual({
      ok: true,
      seats: [
        { label: "А1", group: "А", price: 5000 },
        { label: "А2", group: "А", price: 5000 },
        { label: "Б1", group: "Б", price: 3000 },
      ],
      taken: ["А1"],
      mine: ["А2"],
    });
  });

  it("чужую таблицу подменой адреса не прочитать", async () => {
    const { ctx } = setup();
    const r = await seatsLayout(ctx, initData(7), { ...q, table: "requests", label: "phone" });
    expect(r).toEqual({ ok: false, reason: "unknown" });
    expect(seatStep(spec, q)).toBe(true);
    expect(seatStep(spec, { ...q, price: undefined })).toBe(false);
  });

  it("без подписи Telegram и у незапущенного бота схемы нет", async () => {
    expect(await seatsLayout(setup().ctx, "hash=00&user=%7B%7D", q)).toEqual({
      ok: false,
      reason: "auth",
    });
    expect(await seatsLayout(setup({ builder: undefined }).ctx, initData(7), q)).toEqual({
      ok: false,
      reason: "off",
    });
  });
});
