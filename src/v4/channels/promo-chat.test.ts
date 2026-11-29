import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct } from "../core/platform";
import { createPromo } from "../core/promo";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";

/**
 * Промокод в чате (047): на карточке неоплаченного заказа кнопка «Промокод»,
 * покупатель пишет код — сумма к оплате меньше, строка со скидкой; неверный код —
 * понятный отказ. В Direct (кнопок три) существующий код можно просто написать.
 */
const A = "acacacac-0000-4000-8000-00000000c047";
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
  minDate: "2026-12-10",
};

let pg: PGlite;
let productId = "";
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const saved = await saveProduct(db(), {
    botId: A,
    title: "Мини-курс",
    kind: "file",
    priceMinor: 500_000,
  });
  if (!saved.ok) throw new Error(saved.code);
  productId = saved.value;
  const p = await createPromo(db(), {
    botId: A,
    code: "VESNA20",
    kind: "percent",
    value: 20,
    currency: null,
    maxUses: null,
    oncePerBuyer: false,
    expiresAt: null,
    by: "seller",
  });
  if (!p.ok) throw new Error(p.reason);
}, 60_000);
afterAll(async () => pg.close());

function chat(channel: "telegram" | "instagram", chatId: string) {
  const calls: { text: string; buttons: { label: string; data: string }[] }[] = [];
  const send = async (m: { text: string; buttons: { label: string; data: string }[] }) => {
    calls.push({ text: m.text, buttons: m.buttons });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  let n = 0;
  const tap = (t: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
    runShopHook(db(), {
      botId: A,
      shop,
      send,
      event: { eventId: `${chatId}-${++n}`, channel, chatId, windowOpen: true, tap: t },
    });
  return { calls, tap, last: () => calls.at(-1)! };
}

async function toOrder(c: ReturnType<typeof chat>) {
  await c.tap({ kind: "button", data: `open:${productId}` });
  const buy = c.last().buttons.find((b) => b.data.startsWith("offer:"));
  await c.tap({ kind: "button", data: buy!.data });
  for (let i = 0; i < 5 && !/^№\d/.test(c.last().text); i++) {
    const next = c.last().buttons.find((b) => b.data !== "back" && b.data !== "human");
    if (!next) break;
    await c.tap({ kind: "button", data: next.data });
  }
  expect(c.last().text).toMatch(/^№\d/);
}

describe("промокод на карточке заказа", () => {
  it("«Промокод» → неверный код — отказ, верный — скидка и меньший долг", async () => {
    const c = chat("telegram", "tg-promo");
    await toOrder(c);
    expect(c.last().text).toContain("Осталось оплатить: 5000.00 KZT");
    const btn = c.last().buttons.find((b) => b.data === "promo");
    expect(btn?.label).toBe("Промокод");

    await c.tap({ kind: "button", data: "promo" });
    expect(c.last().text).toContain("Напишите промокод одним сообщением.");
    expect(c.last().buttons.some((b) => b.data === "promo")).toBe(false);

    await c.tap({ kind: "text", text: "LETO" });
    expect(c.last().text).toContain("Такого промокода нет.");

    await c.tap({ kind: "button", data: "promo" });
    await c.tap({ kind: "text", text: "vesna20" });
    expect(c.last().text).toContain("Промокод VESNA20: −1000.00 KZT");
    expect(c.last().text).toContain("Осталось оплатить: 4000.00 KZT");
    expect(c.last().buttons.some((b) => b.data === "promo")).toBe(false);
  });

  it("Direct: код без кнопки применяется; обычное слово латиницей не считается кодом-отказом", async () => {
    const c = chat("instagram", "ig-promo");
    await toOrder(c);
    const before = c.calls.length;
    await c.tap({ kind: "text", text: "hello" });
    // Не код магазина: никакого «Такого промокода нет», текст идёт обычным путём.
    expect(c.calls.slice(before).some((m) => m.text.includes("промокода нет"))).toBe(false);
    await c.tap({ kind: "text", text: "VESNA20" });
    expect(c.last().text).toContain("Промокод VESNA20: −1000.00 KZT");
  });
});
