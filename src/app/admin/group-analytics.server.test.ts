import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultFxProvider, resetPricingCache, setFxProvider } from "@/core/pricing/pricing";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { fakeDb } from "../../../tests/fake-db";

// Цифры классов берём из страницы подписок; здесь проверяется сводка, а не она.
vi.mock("./grade-subs.server", () => ({
  gradeSubsPage: async () => ({
    stats: [
      { classId: "c1", active: 3, ending: 1, ended: 2, blocked: 0 },
      { classId: "c2", active: 1, ending: 0, ended: 0, blocked: 0 },
    ],
  }),
}));

const { groupAnalytics } = await import("./group-analytics.server");

const MAIN = "00000000-0000-0000-0000-0000000000a1";
const SUBS = "00000000-0000-0000-0000-0000000000b2";
const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();

let id = 1;
const order = (bot: string, tg: number, total: number, d = 1) => ({
  id: id++,
  bot_id: bot,
  total,
  paid_amount: null,
  currency: "KZT",
  status: "delivered",
  fulfillment_kind: "digital",
  platform: "telegram",
  telegram_id: tg,
  created_at: ago(d),
});

function shopCtx(bot: string, name: string, grade: boolean, orders: unknown[], users: number[]) {
  const db = fakeDb({ maxRows: 1000 });
  db.tables.orders = orders as never[];
  db.tables.order_items = [];
  db.tables.bot_users = users.map((tg) => ({
    bot_id: bot,
    user_key: `tg:${tg}`,
    telegram_id: tg,
    created_at: ago(40),
  }));
  return {
    tenant: { id: bot, name, modules: {}, settings: grade ? { grade_subs: true } : {} },
    timezone: "Asia/Almaty",
    db,
  } as unknown as TenantContext;
}

beforeEach(() => {
  resetPricingCache();
  setFxProvider(() => Promise.reject(new Error("offline")));
});
afterEach(() => setFxProvider(defaultFxProvider));

describe("общая аналитика магазинов группы", () => {
  it("один магазин — сводить нечего", async () => {
    expect(await groupAnalytics([shopCtx(MAIN, "Основной", false, [], [])], 30)).toBeNull();
  });

  it("складывает выручку и заказы, покупатель в двух магазинах считается один раз", async () => {
    // Основной: 10 и 11 купили; подписки: 10 (он же в основном) и 20 (новый человек).
    const main = shopCtx(
      MAIN,
      "Основной",
      false,
      [order(MAIN, 10, 5000), order(MAIN, 11, 3000)],
      [10, 11, 12],
    );
    const subs = shopCtx(
      SUBS,
      "Подписки",
      true,
      [order(SUBS, 10, 2000), order(SUBS, 20, 7000), order(SUBS, 20, 2000, 50)],
      [10, 20],
    );
    const g = (await groupAnalytics([main, subs], 30))!;
    expect(g.shops.map((s) => [s.name, s.current.revenue, s.current.orders])).toEqual([
      ["Основной", 8000, 2],
      ["Подписки", 9000, 2],
    ]);
    expect(g.total).toEqual({ currency: "KZT", revenue: 17000, orders: 4, avgCheck: 4250 });
    expect(g.buyers).toBe(3);
    expect(g.inSeveral).toBe(1);
    // Подписку купили 10 и 20; в основном боте есть только 10.
    expect(g.subs).toEqual({ active: 4, ending: 1, ended: 2, buyers: 2, fromOtherBots: 1 });
  });

  it("сбой чтения базы покупателей другого бота — ошибка, а не «0 пришли»", async () => {
    const main = shopCtx(MAIN, "Основной", false, [order(MAIN, 10, 5000)], [10]);
    const subs = shopCtx(SUBS, "Подписки", true, [order(SUBS, 10, 2000)], [10]);
    const db = main.db as unknown as { from: (t: string) => unknown };
    const orig = db.from.bind(db);
    const broken = { data: null, error: { message: "timeout" } };
    db.from = (t: string) => {
      if (t !== "bot_users") return orig(t);
      const q: Record<string, unknown> = {};
      for (const k of ["select", "in", "eq", "gte", "lt", "order", "range"]) q[k] = () => q;
      q.then = (ok: (v: unknown) => unknown) => ok(broken);
      return q;
    };
    await expect(groupAnalytics([main, subs], 30)).rejects.toThrow();
  });
});
