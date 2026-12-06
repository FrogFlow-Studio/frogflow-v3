import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct } from "../core/platform";
import { createOffer, pressBuy } from "../seller/offers";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";

/**
 * Разбор 10.1 и 10.3: «Купить» по устаревшему предложению рисовало новую цену
 * без слова, почему; снятый товар молча открывал каталог; физическое и цифровое
 * в одном заказе роняли ход (сбой, тишина). Теперь покупатель видит причину.
 */
const A = "acacacac-0000-4000-8000-00000000c103";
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
let events = 0;
let guide = "";
let cake = "";
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const g = await saveProduct(db(), { botId: A, title: "Гайд", kind: "file", priceMinor: 500_000 });
  if (!g.ok) throw new Error(g.code);
  guide = g.value;
  const c = await saveProduct(db(), { botId: A, title: "Торт", kind: "file", priceMinor: 900_000 });
  if (!c.ok) throw new Error(c.code);
  cake = c.value;
  await pg.query("update v4.products set physical = true where id = $1", [cake]);
}, 60_000);
afterAll(async () => pg.close());

function chat(chatId: string) {
  const calls: { text: string; buttons: { label: string; data: string }[] }[] = [];
  const tap = (t: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
    runShopHook(db(), {
      botId: A,
      shop,
      send: async (m) => {
        calls.push({ text: m.text, buttons: m.buttons });
        return { outcome: "sent", messageId: `m${calls.length}` };
      },
      event: {
        eventId: `${chatId}-${++events}`,
        channel: "telegram",
        chatId,
        windowOpen: true,
        tap: t,
      },
    });
  const offerButton = () => calls.at(-1)!.buttons.find((b) => b.data.startsWith("offer:"))!;
  return { tap, last: () => calls.at(-1)!, offerButton };
}

/** Нажимать дальше, пока не появится заказ или выбор закончится. */
async function toOrder(c: ReturnType<typeof chat>) {
  await c.tap({ kind: "button", data: c.offerButton().data });
  for (let i = 0; i < 5 && /^Язык|Страна|Оплата/.test(c.last().text); i++) {
    const next = c.last().buttons.find((b) => b.data !== "back" && b.data !== "human");
    if (!next) break;
    await c.tap({ kind: "button", data: next.data });
  }
}

describe("устаревшее предложение (10.3)", () => {
  it("срок вышел — новая карточка и строка «истекло», а не молча новая цена", async () => {
    const c = chat("3001");
    await c.tap({ kind: "button", data: `open:${guide}` });
    const old = c.offerButton().data;
    await pg.query(
      "update v4.offers set expires_at = now() - interval '1 hour' where bot_id = $1",
      [A],
    );
    // Шаги оформления (язык, страна) проходим; «Купить» в конце — по устаревшему.
    let text = "";
    await c.tap({ kind: "button", data: old });
    for (let i = 0; i < 6; i++) {
      text = c.last().text;
      if (text.includes("истекло") || /^№\d/.test(text)) break;
      const next = c.last().buttons.find((b) => b.data !== "back" && b.data !== "human");
      if (!next) break;
      await c.tap({ kind: "button", data: next.data });
    }
    expect(text).toContain("Прежнее предложение истекло");
    expect(c.offerButton().data).not.toBe(old);
  });

  it("товар сняли с продажи — каталог со строкой «нет», не молча", async () => {
    const c = chat("3002");
    const extra = await saveProduct(db(), {
      botId: A,
      title: "Чек-лист",
      kind: "file",
      priceMinor: 100_000,
    });
    if (!extra.ok) throw new Error(extra.code);
    await c.tap({ kind: "button", data: `open:${extra.value}` });
    await pg.query(
      "update v4.offers set expires_at = now() - interval '1 hour' where bot_id = $1",
      [A],
    );
    await pg.query(
      "update v4.products set status = 'archived', archived_at = now() where id = $1",
      [extra.value],
    );
    await toOrder(c);
    let text = c.last().text;
    for (let i = 0; i < 6 && !text.includes("сейчас нет"); i++) {
      const next = c.last().buttons.find((b) => b.data !== "back" && b.data !== "human");
      if (!next) break;
      await c.tap({ kind: "button", data: next.data });
      text = c.last().text;
    }
    expect(text).toContain("Этого товара сейчас нет");
  });
});

describe("физическое и цифровое в одном заказе (10.1)", () => {
  it("нажатие «Купить» — отказ с причиной, а не сбой хода", async () => {
    const buyer = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [A])
    ).rows[0]!.id;
    const made = await createOffer(db(), {
      botId: A,
      buyerId: buyer,
      productIds: [guide, cake],
      mode: "live",
    });
    if (!made.ok) {
      expect(made.reason).toBe("mixed_cart");
      return;
    }
    const pressed = await pressBuy(db(), { botId: A, buyerId: buyer, offerId: made.offer.offerId });
    expect(pressed).toEqual({ kind: "refused", reason: "mixed_cart" });
  });
});
