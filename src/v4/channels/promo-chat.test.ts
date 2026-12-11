import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct } from "../core/platform";
import { createPromo } from "../core/promo";
import { issueGift } from "../seller/gifts";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { orderActOf } from "./card";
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

function chat(channel: "telegram" | "instagram", chatId: string, over: Partial<CheckoutShop> = {}) {
  const calls: { text: string; buttons: { label: string; data: string }[] }[] = [];
  const send = async (m: { text: string; buttons: { label: string; data: string }[] }) => {
    calls.push({ text: m.text, buttons: m.buttons });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  let n = 0;
  const tap = (t: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
    runShopHook(db(), {
      botId: A,
      shop: { ...shop, ...over },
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

const isPromo = (data: string) => orderActOf(data)?.act === "promo";

describe("промокод на карточке заказа", () => {
  it("«Промокод» → неверный код — отказ, верный — скидка и меньший долг", async () => {
    const c = chat("telegram", "tg-promo");
    await toOrder(c);
    expect(c.last().text).toContain("Осталось оплатить: 5000.00 KZT");
    const btn = c.last().buttons.find((b) => isPromo(b.data));
    expect(btn?.label).toBe("Промокод");

    // Кнопка несёт id заказа (12.8) — жмём её как есть.
    await c.tap({ kind: "button", data: btn!.data });
    expect(c.last().text).toContain("Напишите промокод одним сообщением.");
    expect(c.last().buttons.some((b) => isPromo(b.data))).toBe(false);

    await c.tap({ kind: "text", text: "LETO" });
    expect(c.last().text).toContain("Такого промокода нет.");

    await c.tap({ kind: "button", data: "promo" });
    await c.tap({ kind: "text", text: "vesna20" });
    expect(c.last().text).toContain("Промокод VESNA20: −1000.00 KZT");
    expect(c.last().text).toContain("Осталось оплатить: 4000.00 KZT");
    expect(c.last().buttons.some((b) => isPromo(b.data))).toBe(false);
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

  it("без модуля «Скидки и промокоды» кнопки нет и написанный код не применяется", async () => {
    const off = { modules: { coupons: false } };
    const c = chat("telegram", "tg-promo-off", off);
    await toOrder(c);
    expect(c.last().buttons.some((b) => isPromo(b.data))).toBe(false);
    await c.tap({ kind: "button", data: "promo" });
    expect(c.last().text).not.toContain("Напишите промокод");
    await c.tap({ kind: "text", text: "VESNA20" });
    expect(c.calls.some((m) => m.text.includes("Промокод VESNA20"))).toBe(false);
    const d = chat("instagram", "ig-promo-off", off);
    await toOrder(d);
    await d.tap({ kind: "text", text: "VESNA20" });
    expect(d.calls.some((m) => m.text.includes("Промокод VESNA20"))).toBe(false);
    const used = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders o join v4.buyer_channels bc on bc.buyer_id = o.buyer_id where bc.external_id in ('tg-promo-off', 'ig-promo-off') and o.promo_discount_minor > 0",
    );
    expect(used.rows[0]!.n).toBe(0);
  });
});

describe("слова покупателя без модели: промокод и сертификат (разбор 33.4)", () => {
  it("«есть промокод» без заказа — как его ввести; в заказе — поле промокода и скидка", async () => {
    const c = chat("telegram", "tg-promo-word");
    await c.tap({ kind: "start", payload: "" });
    await c.tap({ kind: "text", text: "У меня есть промокод!" });
    expect(c.last().text).toContain("Промокод вводится в заказе");
    expect(c.last().text).toContain("«Купить»");
    await toOrder(c);
    await c.tap({ kind: "text", text: "куда ввести промокод?" });
    expect(c.last().text).toContain("Напишите промокод одним сообщением.");
    await c.tap({ kind: "text", text: "VESNA20" });
    expect(c.last().text).toContain("Промокод VESNA20: −1000.00 KZT");
  });

  it("без модуля промокодов слово «промокод» подсказку не даёт", async () => {
    const c = chat("telegram", "tg-promo-word-off", { modules: { coupons: false } });
    await c.tap({ kind: "start", payload: "" });
    await c.tap({ kind: "text", text: "промокод" });
    expect(c.calls.some((m) => m.text.includes("Промокод вводится"))).toBe(false);
  });

  it("промокод кириллицей, как в v3 (24.2, 102)", async () => {
    const p = await createPromo(db(), {
      botId: A,
      code: "весна10",
      kind: "percent",
      value: 10,
      currency: null,
      maxUses: null,
      oncePerBuyer: false,
      expiresAt: null,
      by: "seller",
    });
    expect(p.ok).toBe(true);
    const c = chat("telegram", "tg-cyr");
    await toOrder(c);
    await c.tap({ kind: "button", data: "promo" });
    await c.tap({ kind: "text", text: "Весна10" });
    expect(c.last().text).toContain("Промокод ВЕСНА10: −500.00 KZT");
  });

  it("код подарочного сертификата в поле промокода — сумма к оплате меньше (18.2, 100)", async () => {
    await issueGift(db(), {
      botId: A,
      code: "PODAROK-7",
      faceMinor: 200_000,
      currency: "KZT",
      buyerId: null,
      servedBy: "v4",
    });
    const c = chat("telegram", "tg-gift");
    await toOrder(c);
    await c.tap({ kind: "button", data: "promo" });
    await c.tap({ kind: "text", text: "podarok-7" });
    expect(c.last().text).toContain("Осталось оплатить: 3000.00 KZT");
    const left = await pg.query<{ b: number }>(
      "select balance_minor::int b from v4.gift_codes where bot_id = $1 and code = 'PODAROK-7'",
      [A],
    );
    expect(left.rows[0]!.b).toBe(0);
    // Без модуля сертификатов тот же код — «такого промокода нет».
    await issueGift(db(), {
      botId: A,
      code: "PODAROK-8",
      faceMinor: 100_000,
      currency: "KZT",
      buyerId: null,
      servedBy: "v4",
    });
    const off = chat("telegram", "tg-gift-off", {
      modules: { coupons: true, gift_certificates: false },
    });
    await toOrder(off);
    await off.tap({ kind: "button", data: "promo" });
    await off.tap({ kind: "text", text: "PODAROK-8" });
    expect(off.last().text).toContain("Такого промокода нет.");
  });

  it("«у меня подарочный сертификат» — продавцу: дело handoff и ответ покупателю", async () => {
    const c = chat("telegram", "tg-gift-word");
    await c.tap({ kind: "start", payload: "" });
    await c.tap({ kind: "text", text: "у меня подарочный сертификат" });
    expect(c.last().text).toContain("Сертификат применяет продавец");
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases k join v4.buyer_channels bc on bc.buyer_id = k.buyer_id where bc.external_id = 'tg-gift-word' and k.kind = 'handoff'",
    );
    expect(cases.rows[0]!.n).toBe(1);
    const off = chat("telegram", "tg-gift-word-off", { modules: { gift_certificates: false } });
    await off.tap({ kind: "start", payload: "" });
    await off.tap({ kind: "text", text: "у меня подарочный сертификат" });
    expect(off.calls.some((m) => m.text.includes("Сертификат применяет"))).toBe(false);
  });
});
