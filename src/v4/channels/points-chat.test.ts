import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct } from "../core/platform";
import { setPointsRates } from "../core/points";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { orderActOf } from "./card";
import { runShopHook } from "./shop-hook";

/**
 * Баллы в чате (121, этап 9.1): на карточке неоплаченного заказа баланс и кнопка
 * «Списать N баллов (−сумма)»; нажатие уменьшает долг, второе нажатие ничего не
 * списывает; без модуля «Программа лояльности» ни баланса, ни кнопки.
 */
const A = "acacacac-0000-4000-8000-00000000c121";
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
  await setPointsRates(db(), { botId: A, earnPct: 5, redeemPct: 50 });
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

async function givePoints(chatId: string, points: number) {
  await pg.query(
    `insert into v4.points (bot_id, buyer_id, kind, delta, created_by)
     select $1, bc.buyer_id, 'migrated', $3, 'test' from v4.buyer_channels bc
     where bc.bot_id = $1 and bc.external_id = $2`,
    [A, chatId, points],
  );
}

/** Карточку заказа заново: кнопка «Каталог»→ нет; жмём действие «order:<id>» с карточки. */
async function refresh(c: ReturnType<typeof chat>) {
  const any = c.last().buttons.find((b) => orderActOf(b.data)?.orderId);
  const id = orderActOf(any!.data)!.orderId!;
  await c.tap({ kind: "button", data: `order:${id}` });
}

const isPoints = (data: string) => orderActOf(data)?.act === "points";

describe("баллы на карточке заказа", () => {
  it("баланс и «Списать» → долг меньше, строка со списанием, кнопки больше нет", async () => {
    const c = chat("tg-points");
    await toOrder(c);
    expect(c.last().buttons.some((b) => isPoints(b.data))).toBe(false);
    await givePoints("tg-points", 3000);
    await refresh(c);
    expect(c.last().text).toContain("Ваши баллы: 3000");
    const btn = c.last().buttons.find((b) => isPoints(b.data));
    // 50 % от 5 000 ₸ = 2 500 баллов.
    expect(btn?.label).toBe("Списать 2500 баллов (−2500.00 KZT)");
    await c.tap({ kind: "button", data: btn!.data });
    expect(c.last().text).toContain("Списано баллов: 2500 (−2500.00 KZT)");
    expect(c.last().text).toContain("Осталось оплатить: 2500.00 KZT");
    expect(c.last().text).toContain("Ваши баллы: 500");
    expect(c.last().buttons.some((b) => isPoints(b.data))).toBe(false);
    // Старая кнопка ещё раз — второго списания нет.
    await c.tap({ kind: "button", data: btn!.data });
    expect(c.last().text).toContain("Осталось оплатить: 2500.00 KZT");
    const r = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.points where bot_id = $1 and kind = 'redeem'",
      [A],
    );
    expect(r.rows[0]!.n).toBe(1);
  });

  it("без модуля «Программа лояльности» ни баланса, ни кнопки, нажатие не списывает", async () => {
    const off = { modules: { loyalty: false } };
    const c = chat("tg-points-off", off);
    await toOrder(c);
    await givePoints("tg-points-off", 3000);
    await refresh(c);
    expect(c.last().text).not.toContain("Ваши баллы");
    expect(c.last().buttons.some((b) => isPoints(b.data))).toBe(false);
    const any = c.last().buttons.find((b) => orderActOf(b.data)?.orderId);
    await c.tap({ kind: "button", data: `points:${orderActOf(any!.data)!.orderId}` });
    expect(c.last().text).toContain("Осталось оплатить: 5000.00 KZT");
  });
});
