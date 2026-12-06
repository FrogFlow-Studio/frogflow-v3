import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listProducts, saveProduct } from "../core/platform";
import { listVariants, saveVariant, setVariantActive } from "../seller/variants";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";

/**
 * Варианты товара (096, разбор 22.16): продавец заводит «M» и «L» из панели;
 * в чате товар с вариантами показывает выбор (раньше молча возвращал в
 * каталог), вариант покупается обычным путём, снятый вариант не предлагается.
 */
const A = "acacacac-0000-4000-8000-00000000c096";
const B = "bcbcbcbc-0000-4000-8000-00000000c096";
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
let tee = "";
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
  const saved = await saveProduct(db(), {
    botId: A,
    title: "Футболка",
    kind: "file",
    priceMinor: 500_000,
  });
  if (!saved.ok) throw new Error(saved.code);
  tee = saved.value;
}, 60_000);
afterAll(async () => pg.close());

function chat(channel: "telegram" | "instagram", chatId: string) {
  const calls: { text: string; buttons: { label: string; data: string }[] }[] = [];
  const send = async (m: { text: string; buttons: { label: string; data: string }[] }) => {
    calls.push({ text: m.text, buttons: m.buttons });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  const tap = (t: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
    runShopHook(db(), {
      botId: A,
      shop,
      send,
      event: { eventId: `${chatId}-${++events}`, channel, chatId, windowOpen: true, tap: t },
    });
  return { calls, tap, last: () => calls.at(-1)! };
}

describe("варианты товара (096)", () => {
  it("панель: вариант с ценой, правка, снять с продажи; вариант не в списке товаров", async () => {
    const m = await saveVariant(db(), { botId: A, parentId: tee, label: "M", priceMinor: 500_000 });
    const l = await saveVariant(db(), {
      botId: A,
      parentId: tee,
      label: "XL",
      priceMinor: 550_000,
    });
    expect(m.ok && l.ok).toBe(true);
    const lId = l.ok ? l.value : "";
    const renamed = await saveVariant(db(), {
      botId: A,
      parentId: tee,
      label: "L",
      priceMinor: 520_000,
      variantId: lId,
    });
    expect(renamed).toEqual({ ok: true, value: lId });
    expect(
      (await listVariants(db(), A, tee)).map((v) => [v.label, v.priceMinor, v.status]),
    ).toEqual([
      ["M", 500_000, "active"],
      ["L", 520_000, "active"],
    ]);
    expect((await listProducts(db(), A)).map((p) => p.title)).toEqual(["Футболка"]);
    expect(await saveVariant(db(), { botId: A, parentId: tee, label: " ", priceMinor: 1 })).toEqual(
      {
        ok: false,
        code: "bad_status",
      },
    );
    // Вариант варианта и чужой товар — нет.
    expect(await saveVariant(db(), { botId: A, parentId: lId, label: "S", priceMinor: 1 })).toEqual(
      { ok: false, code: "product_not_found" },
    );
    expect(
      await saveVariant(pgliteV4(pg, { botId: B }), {
        botId: B,
        parentId: tee,
        label: "S",
        priceMinor: 1,
      }),
    ).toEqual({ ok: false, code: "product_not_found" });
  });

  it("чат Telegram: товар с вариантами — выбор, вариант — карточка с ценой и покупка", async () => {
    const c = chat("telegram", "tg-var");
    await c.tap({ kind: "button", data: `open:${tee}` });
    expect(c.last().text).toContain("Выберите вариант:");
    expect(c.last().buttons.map((b) => b.label)).toEqual(["M", "L", "Назад"]);
    const lBtn = c.last().buttons.find((b) => b.label === "L")!;
    await c.tap({ kind: "button", data: lBtn.data });
    expect(c.last().text).toContain("5200.00 KZT");
    expect(c.last().buttons.some((b) => b.data.startsWith("offer:"))).toBe(true);
  });

  it("Direct: номер выбирает вариант; снятый вариант не предлагается", async () => {
    const vs = await listVariants(db(), A, tee);
    await setVariantActive(db(), { botId: A, variantId: vs[0]!.id, active: false });
    const c = chat("instagram", "ig-var");
    await c.tap({ kind: "button", data: `open:${tee}` });
    expect(c.last().text).toContain("1. L");
    expect(c.last().text).not.toContain("M");
    await c.tap({ kind: "text", text: "1" });
    expect(c.last().text).toContain("5200.00 KZT");
  });
});
