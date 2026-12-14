import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct } from "../core/platform";
import { setAllLangsOffer } from "../core/all-langs";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { orderActOf } from "./card";
import { runShopHook } from "./shop-hook";

/**
 * «Все языки» ×N в чате (165), как v3 «Все языки ×N» до оформления: на карточке
 * неоплаченного заказа кнопка «Все языки ×2 (+сумма)», нажатие умножает строку,
 * второе — возвращает один язык; без предложения магазина кнопки нет.
 */
const A = "acacacac-0000-4000-8000-00000000c165";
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
    title: "Тетрадь",
    kind: "file",
    priceMinor: 300_000,
  });
  if (!saved.ok) throw new Error(saved.code);
  productId = saved.value;
  for (const [lang, name] of [
    ["ru", "Тетрадь.pdf"],
    ["kk", "Дәптер.pdf"],
  ] as const) {
    await pg.query(
      "insert into v4.product_files (bot_id, product_id, language, storage_path, file_name) values ($1, $2, $3, $4, $5)",
      [A, productId, lang, `${A}/${name}`, name],
    );
  }
}, 60_000);
afterAll(async () => pg.close());

function chat(chatId: string) {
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
      event: { eventId: `${chatId}-${++n}`, channel: "telegram", chatId, windowOpen: true, tap: t },
    });
  return { calls, tap, last: () => calls.at(-1)! };
}

async function toOrder(c: ReturnType<typeof chat>) {
  await c.tap({ kind: "button", data: `open:${productId}` });
  const buy = c.last().buttons.find((b) => b.data.startsWith("offer:"));
  await c.tap({ kind: "button", data: buy!.data });
  for (let i = 0; i < 6 && !/^№\d/.test(c.last().text); i++) {
    const next = c.last().buttons.find((b) => b.data !== "back" && b.data !== "human");
    if (!next) break;
    await c.tap({ kind: "button", data: next.data });
  }
  expect(c.last().text).toMatch(/^№\d/);
}

const isLangs = (data: string) => orderActOf(data)?.act === "langs";
const orderIdOf = (c: ReturnType<typeof chat>) =>
  orderActOf(c.last().buttons.find((b) => orderActOf(b.data)?.orderId)!.data)!.orderId!;

describe("«Все языки» на карточке заказа", () => {
  it("без предложения магазина кнопки нет, нажатие ничего не меняет", async () => {
    const c = chat("tg-langs-off");
    await toOrder(c);
    expect(c.last().buttons.some((b) => isLangs(b.data))).toBe(false);
    await c.tap({ kind: "button", data: `langs:${orderIdOf(c)}` });
    expect(c.last().text).toContain("Осталось оплатить: 3000.00 KZT");
  });

  it("«Все языки ×2» удваивает строку, «Только один язык» возвращает цену", async () => {
    await setAllLangsOffer(db(), { botId: A, on: true });
    const c = chat("tg-langs");
    await toOrder(c);
    const btn = c.last().buttons.find((b) => isLangs(b.data));
    expect(btn?.label).toBe("Все языки ×2 (+3000.00 KZT)");
    await c.tap({ kind: "button", data: btn!.data });
    expect(c.last().text).toContain("Осталось оплатить: 6000.00 KZT");
    expect(c.last().text).toContain("Файлы на всех языках: kk, ru");
    const back = c.last().buttons.find((b) => isLangs(b.data));
    expect(back?.label).toBe("Только один язык (−3000.00 KZT)");
    await c.tap({ kind: "button", data: back!.data });
    expect(c.last().text).toContain("Осталось оплатить: 3000.00 KZT");
    expect(c.last().text).not.toContain("Файлы на всех языках");
    const ev = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.order_events where bot_id = $1 and kind = 'all_langs'",
      [A],
    );
    expect(ev.rows[0]!.n).toBe(2);
  });
});
