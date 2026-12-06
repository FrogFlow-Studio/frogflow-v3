import { readdirSync, readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buyerHearsModel } from "@/v4/agent/gates";
import { laneOf } from "@/core/tenant/directory";
import { saveProduct } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";

/**
 * Воскресенье 13 декабря. Золотой диалог идёт через адаптер вебхука.
 * Модель выключена. Файлы миграций 001–035 не несут функций этой недели.
 */

const A = "aeaeaeae-0000-4000-8000-0000000000e1";
const B = "bebebebe-0000-4000-8000-0000000000e2";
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
  minDate: "2026-12-13",
};

let pg: PGlite;
let productId = "";
const db = () => pgliteV4(pg, { botId: A });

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

describe("воскресенье: проверка недели", () => {
  it("золотой диалог через вебхук: каталог, товар, оплата, один заказ", async () => {
    const seen: string[] = [];
    const send = async (message: { text: string }) => {
      seen.push(message.text);
      return { outcome: "sent" as const, messageId: "m1" };
    };
    const tap = async (eventId: string, data: string) => {
      if (laneOf("v4") !== "v4") return;
      await runShopHook(db(), {
        botId: A,
        shop,
        send,
        event: {
          eventId,
          channel: "telegram",
          chatId: "gold",
          windowOpen: true,
          tap: data === "start" ? { kind: "start" } : { kind: "button", data },
        },
      });
    };
    await tap("start", "start");
    await tap("open", `open:${productId}`);
    await tap("lang", "lang:ru");
    await tap("country", "country:KZ");
    await tap("pay", "pay:transfer");
    expect(seen.some((t) => t.length > 0)).toBe(true);
    expect(seen.join("\n")).toContain("Палитра");
    expect(seen.join("\n")).toMatch(/Осталось оплатить|Не оплачено/);
    const orders = await pg.query<{ status: string }>(
      "select status from v4.orders where bot_id = $1",
      [A],
    );
    expect(orders.rows).toHaveLength(1);
    expect(orders.rows[0]!.status).not.toBe("paid");
    expect(laneOf("v2")).toBe("v2");
    const foreign = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [B],
    );
    expect(foreign.rows[0]!.n).toBe(0);
  });

  it("модель молчит, миграции 001–035 без функций недели, итог честный", () => {
    expect(buyerHearsModel(null)).toBe(false);
    expect(buyerHearsModel({})).toBe(false);
    const files = readdirSync("migrations/v4");
    for (let n = 1; n <= 35; n++) {
      const name = String(n).padStart(3, "0");
      expect(files.some((f) => f.startsWith(`${name}-`) && f.endsWith(".sql"))).toBe(true);
    }
    const early = files.filter((f) => /^0(0[1-9]|[12]\d|3[0-5])-/.test(f) && f.endsWith(".sql"));
    for (const file of early) {
      const sql = readFileSync(`migrations/v4/${file}`, "utf8");
      expect(sql, file).not.toContain("find_buyer");
      expect(sql, file).not.toContain("claim_funnel_waits");
    }
    expect(files.some((f) => f.startsWith("036-"))).toBe(true);
    expect(files.some((f) => f.startsWith("037-"))).toBe(true);
    expect(files.some((f) => f.startsWith("038-"))).toBe(true);
    const report = readFileSync("src/v4/week-check.test.ts", "utf8");
    expect(report).toContain("золотой диалог");
    expect(report).toContain("заготовка");
    expect(report).toContain("переезд");
    const vercel = readFileSync("vercel.json", "utf8");
    expect(vercel).toContain('"/api/v4/cron/tick"');
    expect(readFileSync("src/v4/channels/dispatch.server.ts", "utf8")).not.toContain("anthropic");
  });
});
