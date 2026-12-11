import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildAdminNav } from "@/app/admin/nav-model";
import { roleAllows } from "@/core/auth/roles";
import { noteCase } from "@/v4/screens/seller-day";
import { laneOf } from "@/core/tenant/directory";
import { saveProduct, touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { saveFunnel } from "./funnel";
import { startFunnel } from "./funnel-start";
import { runShopHook } from "./shop-hook";

/**
 * Суббота 12 декабря. Гонки уже подключённого. Нового продукта нет.
 * v2 в схему v4 не пишет.
 */

const A = "adadadad-0000-4000-8000-0000000000d1";
const B = "bdbdbdbd-0000-4000-8000-0000000000d2";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: [],
  minDate: "2026-12-12",
};

let pg: PGlite;
let productId = "";
const db = () => pgliteV4(pg, { botId: A });
const send = async () => ({ outcome: "sent" as const, messageId: "m1" });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
  const saved = await saveProduct(db(), {
    botId: A,
    title: "Палитра",
    kind: "file",
    priceMinor: 5000,
  });
  if (!saved.ok) throw new Error(saved.code);
  productId = saved.value;
}, 60_000);
afterAll(async () => pg.close());

describe("суббота: гонки", () => {
  it("два вебхука одной оплаты — одна запись памяти и один заказ", async () => {
    const chat = "race";
    await touchBuyer(db(), { botId: A, channel: "telegram", externalId: chat });
    const step = async (eventId: string, data: string) =>
      runShopHook(db(), {
        botId: A,
        shop,
        send,
        event: {
          eventId,
          channel: "telegram",
          chatId: chat,
          windowOpen: true,
          tap: { kind: "button", data },
        },
      });
    await step("open", `open:${productId}`);
    await step("lang", "lang:ru");
    await step("country", "country:KZ");
    const [one, two] = await Promise.all([
      step("pay-a", "pay:transfer"),
      step("pay-b", "pay:transfer"),
    ]);
    expect([one.sent, two.sent].filter(Boolean).length).toBeGreaterThan(0);
    const orders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    expect(orders.rows[0]!.n).toBe(1);
    const memory = await pg.query<{ shop_rev: number }>(
      "select shop_rev from v4.buyer_channels where bot_id = $1 and external_id = $2",
      [A, chat],
    );
    expect(memory.rows[0]!.shop_rev).toBeGreaterThan(0);
  });

  it("v2 молчит: дорожка не v4, заказов и дел у чужого магазина нет", async () => {
    expect(laneOf("v2")).toBe("v2");
    expect(laneOf("v2")).not.toBe("v4");
    const orders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [B],
    );
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1",
      [B],
    );
    expect(orders.rows[0]!.n).toBe(0);
    expect(cases.rows[0]!.n).toBe(0);
    const route = readFileSync("src/routes/api/telegram.$botId.ts", "utf8");
    expect(route).not.toContain("shopTurn");
    expect(route).not.toContain("startFunnel");
  });

  it("панель и телеграм — одно дело, низ из четырёх, зритель продажи не двигает", async () => {
    const panel = await noteCase(db(), { botId: A, line: "перезвонить", by: "panel:mira" });
    const telegram = await noteCase(db(), { botId: A, line: "перезвонить", by: "telegram:mira" });
    expect(panel.ok && telegram.ok).toBe(true);
    if (panel.ok && telegram.ok) expect(panel.caseId).toBe(telegram.caseId);
    const selling = {
      platform: "v4" as const,
      role: "viewer",
      modules: { manager_chat: true, coupons: true },
      vertical: "courses",
      ticketsOpen: 0,
      homeworkWaiting: 0,
      undelivered: 0,
    };
    const nav = buildAdminNav(selling);
    expect(nav.primary.map((i) => i.to)).toEqual([
      "/admin/v4-today",
      "/admin/v4-orders",
      "/admin/v4-catalog",
      "/admin/v4-promos",
    ]);
    expect(nav.primary).toHaveLength(4);
    const quiet = buildAdminNav({ ...selling, sells: false, pricelist: { rows: 1 } });
    expect(quiet.primary.map((i) => i.to)).not.toContain("/admin/orders");
    expect(quiet.primary.map((i) => i.to)).not.toContain("/admin/products");
    expect(roleAllows("viewer", "manager")).toBe(false);
    const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      git: { deploymentEnabled: Record<string, boolean> };
      crons?: { path: string }[];
    };
    expect(vercel.git.deploymentEnabled.v4).toBe(false);
    expect(vercel.git.deploymentEnabled["**"]).toBe(false);
    expect((vercel.crons ?? []).some((c) => c.path === "/api/v4/cron/tick")).toBe(true);
  });

  it("без карточки отправка не отмечается, повтор того же события молчит", async () => {
    await saveFunnel(db(), {
      botId: A,
      name: "Пустая",
      triggerKind: "keyword",
      triggerValue: "пусто",
      steps: [{ kind: "card", payload: { productId: "00000000-0000-4000-8000-000000000000" } }],
    });
    const missing = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "f",
      triggerKind: "keyword",
      triggerValue: "пусто",
      windowOpen: true,
      eventId: "miss",
    });
    expect(missing.delivery).toBeNull();
    await saveFunnel(db(), {
      botId: A,
      name: "Живая",
      triggerKind: "keyword",
      triggerValue: "хочу",
      steps: [{ kind: "card", payload: { productId } }],
    });
    const first = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "f",
      triggerKind: "keyword",
      triggerValue: "хочу",
      windowOpen: true,
      eventId: "once",
    });
    const again = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "f",
      triggerKind: "keyword",
      triggerValue: "хочу",
      windowOpen: true,
      eventId: "once",
    });
    expect(first.delivery).not.toBeNull();
    expect(again.repeat).toBe(true);
    const sends = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.funnel_sends where bot_id = $1",
      [A],
    );
    expect(sends.rows[0]!.n).toBe(1);
  });
});
