import { describe, expect, it, vi } from "vitest";
import { simChat } from "@/core/builder/sim/chat";
import { MemoryStore } from "@/core/builder/sim/memory";
import type { BotSpec } from "@/core/builder/spec";
import { signInitData } from "@/core/storefront/init-data";
import type { TenantContext } from "@/core/tenant/resolve.server";

const h = vi.hoisted(() => ({ store: null as unknown, spec: null as unknown }));
vi.mock("@/core/builder/store.server", () => ({ builderStore: () => h.store }));
vi.mock("@/core/builder/live.server", () => ({ loadSpec: async () => h.spec }));

const { storeLayout } = await import("./store.server");

const TOKEN = "123:TEST";
const ru = (s: string) => ({ ru: s });

function spec(storefront = true): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Кофейня", languages: ["ru"], defaultLanguage: "ru" },
    tables: {
      products: {
        label: ru("Товары"),
        fields: {
          name: { type: "text", label: ru("Название") },
          price: { type: "money", label: ru("Цена") },
        },
      },
    },
    start: "shop",
    steps: {
      shop: {
        type: "block",
        block: "shop.cart",
        params: { storefront, currency: "KGS" },
        next: "end",
        onFail: "end",
      },
      end: { type: "end", text: ru("Спасибо") },
    },
  } as BotSpec;
}

async function setup(o: { storefront?: boolean; settings?: Record<string, unknown> } = {}) {
  const store = new MemoryStore({
    products: [
      { name: "Капучино", price: 150, photo: "https://img.test/c.jpg", description: "250 мл" },
      { name: "Без цены", price: null },
      { name: "Круассан", price: 120, photo: "javascript:alert(1)" },
    ],
    orders: [{ number: 1, chat_id: "7", total: 999 }],
  });
  h.store = store;
  h.spec = spec(o.storefront ?? true);
  const chat = simChat(h.spec as BotSpec, { store, chatId: "42" });
  await chat.command("start");
  const ctx = {
    tenant: {
      id: "b",
      settings: { served_by: "v2", builder_on: true, builder: { live_version: 1 }, ...o.settings },
      telegramTokenEnc: "enc",
    },
    secrets: { telegramToken: () => TOKEN },
  } as unknown as TenantContext;
  return { ctx };
}
const initData = (id: number) =>
  signInitData(
    { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id }) },
    TOKEN,
  );

describe("витрина в приложении внутри чата", () => {
  it("товары с ценой, только поля товара, фото только по https", async () => {
    const { ctx } = await setup();
    expect(await storeLayout(ctx, initData(42))).toEqual({
      ok: true,
      currency: "KGS",
      products: [
        {
          id: "1",
          name: "Капучино",
          price: 150,
          description: "250 мл",
          photo: "https://img.test/c.jpg",
        },
        { id: "3", name: "Круассан", price: 120, description: "", photo: null },
      ],
    });
  });

  it("гость не на шаге витрины — товаров не видно", async () => {
    const off = await setup({ storefront: false });
    expect(await storeLayout(off.ctx, initData(42))).toEqual({ ok: false, reason: "unknown" });
    const other = await setup();
    expect(await storeLayout(other.ctx, initData(7))).toEqual({ ok: false, reason: "unknown" });
  });

  it("без подписи Telegram, у клиента прежней платформы и у незапущенного бота витрины нет", async () => {
    const { ctx } = await setup();
    expect(await storeLayout(ctx, "user=%7B%22id%22%3A42%7D&hash=bad")).toMatchObject({
      ok: false,
      reason: "auth",
    });
    const v1 = await setup({ settings: { served_by: "v1" } });
    expect(await storeLayout(v1.ctx, initData(42))).toEqual({ ok: false, reason: "off" });
    const off = await setup({ settings: { builder: {} } });
    expect(await storeLayout(off.ctx, initData(42))).toEqual({ ok: false, reason: "off" });
  });
});
