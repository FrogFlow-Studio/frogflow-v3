import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import {
  CHAT_EXPIRE_KEY,
  CHAT_EXPIRE_SINCE_KEY,
  chatExpireWrites,
  expireChatOrders,
  parseChatExpireHours,
} from "./chat-expire";

/**
 * Неоплаченные заказы из чата (18.12.2026: у одного клиента 315 заказов «ждёт
 * оплаты» копились с 11.12). Автоотмена — по настройке продавца, выключена по
 * умолчанию и не трогает заказы, оформленные до её включения.
 */
const BOT = "00000000-0000-0000-0000-0000000000ee";
const NOW = new Date("2026-12-20T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function setup(orders: Record<string, unknown>[], settings: Record<string, string>) {
  const db = fakeDb();
  db.tables.app_settings = Object.entries(settings).map(([key, value]) => ({
    bot_id: BOT,
    key,
    value,
  }));
  db.tables.products = [{ id: "cake", bot_id: BOT, stock_quantity: 2 }];
  db.tables.orders = orders.map((o) => ({
    bot_id: BOT,
    payment_proof_path: null,
    paid_amount: 0,
    platform: "instagram",
    status: "awaiting_payment",
    ...o,
  }));
  db.tables.order_items = orders.map((o) => ({
    id: `i${String(o.id)}`,
    order_id: o.id,
    product_id: "cake",
    quantity: 1,
  }));
  db.tables.order_events = [];
  db.tables.zernio_logs = [];
  const ctx = {
    tenant: { id: BOT, modules: { stock: true }, settings: {} },
    db,
  } as unknown as TenantContext;
  return { db, ctx };
}

const on = { [CHAT_EXPIRE_KEY]: "48", [CHAT_EXPIRE_SINCE_KEY]: hoursAgo(24 * 30) };

describe("автоотмена неоплаченных заказов из чата", () => {
  it("выключено по умолчанию: ни один заказ не отменяется", async () => {
    const { db, ctx } = setup([{ id: 1, created_at: hoursAgo(200) }], {});
    expect(await expireChatOrders(ctx, NOW)).toBeNull();
    expect(db.tables.orders![0]!.status).toBe("awaiting_payment");
  });

  it("срок вышел — отмена с возвратом на склад; свежие, с чеком, с оплатой и с сайта — нет", async () => {
    const { db, ctx } = setup(
      [
        { id: 1, created_at: hoursAgo(49) },
        { id: 2, created_at: hoursAgo(47) },
        { id: 3, created_at: hoursAgo(49), payment_proof_path: "proofs/x.jpg" },
        { id: 4, created_at: hoursAgo(49), paid_amount: 500 },
        { id: 5, created_at: hoursAgo(49), platform: "web" },
        { id: 6, created_at: hoursAgo(49), platform: "telegram" },
        { id: 7, created_at: hoursAgo(49), status: "awaiting_confirmation" },
      ],
      on,
    );
    expect(await expireChatOrders(ctx, NOW)).toEqual({ cancelled: 2 });
    expect(db.tables.orders!.map((o) => [o.id, o.status])).toEqual([
      [1, "cancelled"],
      [2, "awaiting_payment"],
      [3, "awaiting_payment"],
      [4, "awaiting_payment"],
      [5, "awaiting_payment"],
      [6, "cancelled"],
      [7, "awaiting_confirmation"],
    ]);
    expect(db.tables.products![0]!.stock_quantity).toBe(4);
    expect(db.tables.zernio_logs!.filter((e) => e.event_type === "order.rejected")).toHaveLength(2);
    // Повтор ничего не трогает.
    expect(await expireChatOrders(ctx, NOW)).toEqual({ cancelled: 0 });
    expect(db.tables.products![0]!.stock_quantity).toBe(4);
  });

  it("заказы, оформленные до включения, не отменяются никогда", async () => {
    const { db, ctx } = setup(
      [
        { id: 1, created_at: hoursAgo(24 * 7) },
        { id: 2, created_at: hoursAgo(50) },
      ],
      { [CHAT_EXPIRE_KEY]: "48", [CHAT_EXPIRE_SINCE_KEY]: hoursAgo(72) },
    );
    expect(await expireChatOrders(ctx, NOW)).toEqual({ cancelled: 1 });
    expect(db.tables.orders!.map((o) => o.status)).toEqual(["awaiting_payment", "cancelled"]);
  });

  it("без отметки включения ничего не отменяем", async () => {
    const { db, ctx } = setup([{ id: 1, created_at: hoursAgo(100) }], {
      [CHAT_EXPIRE_KEY]: "48",
    });
    expect(await expireChatOrders(ctx, NOW)).toBeNull();
    expect(db.tables.orders![0]!.status).toBe("awaiting_payment");
  });

  it("два крона одновременно: каждый заказ отменён и вернул остаток один раз", async () => {
    const { db, ctx } = setup(
      [
        { id: 1, created_at: hoursAgo(49) },
        { id: 2, created_at: hoursAgo(49) },
      ],
      on,
    );
    const [a, b] = await Promise.all([expireChatOrders(ctx, NOW), expireChatOrders(ctx, NOW)]);
    expect((a?.cancelled ?? 0) + (b?.cancelled ?? 0)).toBe(2);
    expect(db.tables.products![0]!.stock_quantity).toBe(4);
  });
});

describe("настройка автоотмены", () => {
  it("только сроки из списка; остальное — выключено", () => {
    expect(parseChatExpireHours("48")).toBe(48);
    expect(parseChatExpireHours("5")).toBeNull();
    expect(parseChatExpireHours("")).toBeNull();
    expect(parseChatExpireHours(null)).toBeNull();
  });

  it("включение запоминает момент, смена срока его не сдвигает, выключение стирает", () => {
    expect(chatExpireWrites("72", null, NOW)).toEqual({
      [CHAT_EXPIRE_KEY]: "72",
      [CHAT_EXPIRE_SINCE_KEY]: NOW.toISOString(),
    });
    expect(chatExpireWrites("24", "72", NOW)).toEqual({ [CHAT_EXPIRE_KEY]: "24" });
    expect(chatExpireWrites("", "72", NOW)).toEqual({
      [CHAT_EXPIRE_KEY]: "",
      [CHAT_EXPIRE_SINCE_KEY]: "",
    });
    expect(chatExpireWrites("13", null, NOW)).toEqual({
      [CHAT_EXPIRE_KEY]: "",
      [CHAT_EXPIRE_SINCE_KEY]: "",
    });
  });
});
