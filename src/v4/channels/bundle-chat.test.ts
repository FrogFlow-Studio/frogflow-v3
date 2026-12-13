import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct as save, stocktake } from "../core/platform";
import { setProductBundle } from "../core/bundle-product";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";

/**
 * Набор в чате (122, этап 9.2): карточка товара-набора называет составляющие;
 * покупка списывает их со склада; составляющей нет — «нет в наличии» и без «Купить»;
 * без модуля «Наборы» строки состава нет.
 */
const A = "acacacac-0000-4000-8000-00000000c122";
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
let kit = "";
const ids: Record<string, string> = {};
const db = () => pgliteV4(pg, { botId: A });

async function product(title: string, trackStock: boolean) {
  const r = await save(db(), {
    botId: A,
    title,
    kind: "file",
    priceMinor: 500_000,
    physical: true,
    trackStock,
  });
  if (!r.ok) throw new Error(r.code);
  return r.value;
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  ids.candle = await product("Свеча", true);
  ids.match = await product("Спички", true);
  kit = await product("Набор «Уют»", false);
  for (const [k, n] of [
    ["candle", 2],
    ["match", 5],
  ] as const) {
    const r = await stocktake(db(), {
      botId: A,
      productId: ids[k]!,
      target: n,
      externalRef: `s-${k}`,
      by: "t",
    });
    if (!r.ok) throw new Error(r.code);
  }
  const b = await setProductBundle(db(), {
    botId: A,
    productId: kit,
    parts: [
      { productId: ids.candle!, qty: 1 },
      { productId: ids.match!, qty: 2 },
    ],
    by: "seller",
  });
  if (!b.ok) throw new Error(b.code);
}, 60_000);
afterAll(async () => pg.close());

function chat(chatId: string, over: Partial<CheckoutShop> = {}) {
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
      event: { eventId: `${chatId}-${++n}`, channel: "telegram", chatId, windowOpen: true, tap: t },
    });
  return { calls, tap, last: () => calls.at(-1)! };
}

const onHand = async (id: string) =>
  (await pg.query<{ n: number }>("select v4.stock_on_hand($1, $2)::int n", [A, id])).rows[0]!.n;

describe("набор в чате", () => {
  it("карточка называет состав; покупка списывает составляющие", async () => {
    const c = chat("tg-kit");
    await c.tap({ kind: "button", data: `open:${kit}` });
    expect(c.last().text).toContain("В наборе: Свеча, Спички ×2");
    const buy = c.last().buttons.find((b) => b.data.startsWith("offer:"));
    await c.tap({ kind: "button", data: buy!.data });
    for (let i = 0; i < 5 && !/^№\d/.test(c.last().text); i++) {
      const next = c.last().buttons.find((b) => b.data !== "back" && b.data !== "human");
      if (!next) break;
      await c.tap({ kind: "button", data: next.data });
    }
    expect(c.last().text).toMatch(/^№\d/);
    expect(await onHand(ids.candle!)).toBe(1);
    expect(await onHand(ids.match!)).toBe(3);
  });

  it("составляющей не хватает — «нет в наличии», без «Купить»; без модуля — без состава", async () => {
    const c = chat("tg-kit-2");
    await c.tap({ kind: "button", data: `open:${kit}` });
    expect(c.last().buttons.some((b) => b.data.startsWith("offer:"))).toBe(true);
    const r = await stocktake(db(), {
      botId: A,
      productId: ids.candle!,
      target: 0,
      externalRef: "s-zero",
      by: "t",
    });
    expect(r.ok).toBe(true);
    await c.tap({ kind: "button", data: `open:${kit}` });
    expect(c.last().buttons.some((b) => b.data.startsWith("offer:"))).toBe(false);
    const off = chat("tg-kit-off", { modules: { bundles: false } });
    await off.tap({ kind: "button", data: `open:${kit}` });
    expect(off.last().text).not.toContain("В наборе");
  });
});
