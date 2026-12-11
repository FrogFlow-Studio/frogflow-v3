import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";
import { emptyMemory, keepAccepted } from "./shop-turn";
import { pickNumbers } from "./words";

/**
 * Корзина из нескольких товаров (опись 03.12, 7 золотых диалогов v3: «1, 2»).
 * Покупатель пишет номера товаров из каталога — одно предложение со всеми
 * товарами и итогом, «Купить» создаёт один заказ на все товары.
 */
const A = "abababab-0000-4000-8000-00000000ca01";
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
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  for (const [title, priceMinor] of [
    ["Гайд по уходу", 300_000],
    ["Чек-лист", 100_000],
    ["Мини-курс", 500_000],
  ] as const) {
    const saved = await saveProduct(db(), { botId: A, title, kind: "file", priceMinor });
    if (!saved.ok) throw new Error(saved.code);
  }
}, 60_000);
afterAll(async () => pg.close());

function poster() {
  const calls: { text: string; buttons: { label: string; data: string }[] }[] = [];
  const send = async (m: { text: string; buttons: { label: string; data: string }[] }) => {
    calls.push({ text: m.text, buttons: m.buttons });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  return { calls, send };
}

describe("номера товаров", () => {
  it("«1, 3», «1 и 2», «2+3» — да; один номер, ноль, больше каталога, слова — нет", () => {
    expect(pickNumbers("1, 3", 3)).toEqual([1, 3]);
    expect(pickNumbers("1 и 2", 3)).toEqual([1, 2]);
    expect(pickNumbers("2+3", 3)).toEqual([2, 3]);
    expect(pickNumbers("3, 3, 1", 3)).toEqual([3, 1]);
    expect(pickNumbers("2", 3)).toBeNull();
    expect(pickNumbers("0, 1", 3)).toBeNull();
    expect(pickNumbers("1, 4", 3)).toBeNull();
    expect(pickNumbers("хочу 1 и 2", 3)).toBeNull();
  });
});

describe("корзина в чате", () => {
  it("каталог подсказывает номера; «1, 3» — одна карточка с двумя товарами, «Купить» — один заказ", async () => {
    const box = poster();
    const tap = (eventId: string, t: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
      runShopHook(db(), {
        botId: A,
        shop,
        send: box.send,
        event: { eventId, channel: "telegram", chatId: "tg-cart", windowOpen: true, tap: t },
      });

    await tap("c-1", { kind: "text", text: "каталог" });
    expect(box.calls.at(-1)?.text).toContain("напишите номера через запятую: 1, 3");

    await tap("c-2", { kind: "text", text: "1, 3" });
    const card = box.calls.at(-1)!;
    expect(card.text).toBe(
      "1. Гайд по уходу — 3000.00 KZT\n2. Мини-курс — 5000.00 KZT\nИтого: 8000.00 KZT",
    );
    const buy = card.buttons.find((b) => b.label === "Купить");
    expect(buy?.data).toMatch(/^offer:/);

    // Оформление как у одного товара: язык, способ оплаты — до карточки заказа.
    await tap("c-3", { kind: "button", data: buy!.data });
    for (let i = 0; i < 5 && !/^№\d/.test(box.calls.at(-1)!.text); i++) {
      const next = box.calls.at(-1)!.buttons.find((b) => b.data !== "back");
      if (!next) break;
      await tap(`c-step-${i}`, { kind: "button", data: next.data });
    }
    expect(box.calls.at(-1)?.text).toMatch(/^№\d/);
    const orders = await pg.query<{ n: number; total: string }>(
      `select count(distinct o.id)::int as n, max(o.total_minor)::text as total
         from v4.orders o where o.bot_id = $1`,
      [A],
    );
    expect(orders.rows[0]).toEqual({ n: 1, total: "800000" });
    const items = await pg.query<{ n: number }>(
      "select count(*)::int as n from v4.order_items i join v4.orders o on o.id = i.order_id where o.bot_id = $1",
      [A],
    );
    expect(items.rows[0]).toEqual({ n: 2 });
  });

  it("Direct: каталог страницей названий, «дальше» листает, номер со второй страницы открывает товар (9.8)", async () => {
    const B = "abababab-0000-4000-8000-00000000ca02";
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [B]);
    const dbB = pgliteV4(pg, { botId: B });
    for (let i = 1; i <= 8; i++) {
      const saved = await saveProduct(dbB, {
        botId: B,
        title: `Урок ${i}`,
        kind: "file",
        priceMinor: 100_000 * i,
      });
      if (!saved.ok) throw new Error(saved.code);
    }
    const box = poster();
    const tap = (eventId: string, t: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
      runShopHook(dbB, {
        botId: B,
        shop,
        send: box.send,
        event: { eventId, channel: "instagram", chatId: "ig-pages", windowOpen: true, tap: t },
      });
    await tap("p-1", { kind: "text", text: "каталог" });
    // Товары, созданные в одну миллисекунду, идут по id — порядок читаем из списка.
    const numbered = (text: string) =>
      text
        .split("\n")
        .map((l) => /^(\d+)\. (Урок \d)$/.exec(l))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => [Number(m[1]), m[2]!] as const);
    const first = box.calls.at(-1)!;
    expect(first.text.split("\n")[0]).toBe("1/2");
    expect(numbered(first.text).map(([n]) => n)).toEqual([1, 2, 3, 4, 5, 6]);
    const next = first.buttons.find((b) => b.data === "nav:1");
    expect(next).toBeTruthy();
    await tap("p-2", { kind: "button", data: next!.data });
    const second = box.calls.at(-1)!;
    expect(second.text.split("\n")[0]).toBe("2/2");
    const rest = numbered(second.text);
    expect(rest.map(([n]) => n)).toEqual([7, 8]);
    const seen = new Set([...numbered(first.text), ...rest].map(([, t]) => t));
    expect(seen.size).toBe(8);
    await tap("p-3", { kind: "text", text: "8" });
    expect(box.calls.at(-1)!.text.split("\n")[0]).toBe(rest[1]![1]);
  });

  it("Direct: дату доставки пишут словами — «27.12» выбирает её (11.7)", async () => {
    const week: CheckoutShop = {
      ...shop,
      physical: true,
      dates: ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"],
      minDate: "2026-12-24",
    };
    const box = poster();
    const tap = (eventId: string, t: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
      runShopHook(db(), {
        botId: A,
        shop: week,
        send: box.send,
        event: { eventId, channel: "instagram", chatId: "ig-date", windowOpen: true, tap: t },
      });
    await tap("d-1", { kind: "text", text: "1, 2" });
    const buy = box.calls.at(-1)!.buttons.find((b) => b.data.startsWith("offer:"));
    await tap("d-2", { kind: "button", data: buy!.data });
    for (let i = 0; i < 5 && box.calls.at(-1)!.text.split("\n")[0] !== "Дата"; i++) {
      const next = box.calls.at(-1)!.buttons.find((b) => b.data !== "back" && b.data !== "human");
      if (!next) break;
      await tap(`d-step-${i}`, { kind: "button", data: next.data });
    }
    expect(box.calls.at(-1)!.text.split("\n")[0]).toBe("Дата");
    await tap("d-3", { kind: "text", text: "27.12" });
    expect(box.calls.at(-1)!.text).not.toMatch(/^Дата/);
    const saved = await pg.query<{ date: string | null }>(
      `select shop_memory->'draft'->>'date' as date from v4.buyer_channels
        where bot_id = $1 and channel = 'instagram' and external_id = 'ig-date'`,
      [A],
    );
    expect(saved.rows[0]?.date).toBe("2026-12-27");
  });

  it("Direct: после выдачи поиска номер — из выдачи, не из каталога", async () => {
    const saved = await saveProduct(db(), {
      botId: A,
      title: "Масло для ухода",
      kind: "file",
      priceMinor: 200_000,
    });
    if (!saved.ok) throw new Error(saved.code);
    const box = poster();
    const tap = (eventId: string, t: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
      runShopHook(db(), {
        botId: A,
        shop,
        send: box.send,
        event: { eventId, channel: "instagram", chatId: "ig-found", windowOpen: true, tap: t },
      });
    await tap("f-1", { kind: "text", text: "уход" });
    const list = box.calls.at(-1)!.text;
    expect(list).toContain("1. Гайд по уходу");
    expect(list).toContain("2. Масло для ухода");
    await tap("f-2", { kind: "text", text: "2" });
    expect(box.calls.at(-1)!.text).toContain("Масло для ухода");
    expect(box.calls.at(-1)!.text).not.toContain("Чек-лист");
    // Каталог снова — номера опять каталожные.
    await tap("f-3", { kind: "text", text: "каталог" });
    await tap("f-4", { kind: "text", text: "2" });
    expect(box.calls.at(-1)!.text).toContain("Чек-лист");
  });

  it("карточка точно не дошла — память возвращается на прежний шаг", async () => {
    let fail = false;
    const calls: string[] = [];
    const tap = (eventId: string, text: string) =>
      runShopHook(db(), {
        botId: A,
        shop,
        send: async (m) => {
          calls.push(m.text);
          return fail
            ? { outcome: "failed" as const, messageId: null }
            : { outcome: "sent" as const, messageId: `m${calls.length}` };
        },
        event: {
          eventId,
          channel: "instagram",
          chatId: "ig-back",
          windowOpen: true,
          tap: { kind: "text", text },
        },
      });
    await tap("b-1", "каталог");
    fail = true;
    const lost = await tap("b-2", "уход");
    expect(lost.sent).toBe(false);
    expect(lost.memory.found).toBeUndefined();
    fail = false;
    // Покупатель видел только каталог: «2» — второй товар каталога, а не невидимой выдачи.
    await tap("b-3", "2");
    expect(calls.at(-1)).toContain("Чек-лист");
  });

  it("ответ «позову человека» не дошёл — передача продавцу остаётся (8.8)", async () => {
    let fail = false;
    const tap = (eventId: string, text: string) =>
      runShopHook(db(), {
        botId: A,
        shop,
        send: async () =>
          fail
            ? { outcome: "failed" as const, messageId: null }
            : { outcome: "sent" as const, messageId: "m1" },
        event: {
          eventId,
          channel: "instagram",
          chatId: "ig-human",
          windowOpen: true,
          tap: { kind: "text", text },
        },
      });
    await tap("h-1", "каталог");
    fail = true;
    const lost = await tap("h-2", "позовите человека");
    expect(lost.sent).toBe(false);
    // Дело продавцу уже в книге — бот не говорит поверх продавца.
    expect(lost.memory.handoff).toBe(true);
    // А экран прежний: страница каталога та же.
    expect(lost.memory.page).toBe(0);
  });

  it("keepAccepted: экран прежний, принятое — из хода", () => {
    const before = { ...emptyMemory(), page: 2, listedAt: 1 };
    const after = {
      ...emptyMemory(),
      page: 0,
      found: ["p1"],
      buyerId: "b",
      offerId: "OFF",
      orderId: "o",
      handoff: true,
    };
    expect(keepAccepted(before, after)).toEqual({
      ...before,
      buyerId: "b",
      offerId: "OFF",
      orderId: "o",
      handoff: true,
    });
  });
});
