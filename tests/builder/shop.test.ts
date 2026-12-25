import { describe, expect, it } from "vitest";
import type { BotSpec } from "@/core/builder/spec";
import { simChat } from "./sim";

function spec(): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Кофейня", languages: ["ru"], defaultLanguage: "ru" },
    tables: {
      products: {
        label: { ru: "Товары" },
        fields: {
          name: { type: "text", label: { ru: "Название" } },
          price: { type: "money", label: { ru: "Цена" } },
        },
        rows: [
          { name: "Капучино", price: 1500 },
          { name: "Круассан", price: 1200 },
          { name: "Без цены", price: null },
        ],
      },
      orders: {
        label: { ru: "Заказы" },
        fields: { number: { type: "number", label: { ru: "Номер" } } },
      },
    },
    start: "shop",
    steps: {
      shop: { type: "block", block: "shop.cart", next: "notify", onFail: "closed" },
      notify: {
        type: "notify_owner",
        text: { ru: "Заказ №{order.number}: {order.items}, {order.total}" },
        next: "thanks",
      },
      thanks: { type: "end", text: { ru: "Заказ №{order.number} принят, сумма {order.total} ₸." } },
      closed: { type: "end", text: { ru: "Магазин скоро откроется." } },
    },
  };
}

const btns = (ms: { buttons?: { text: string }[] }[]) =>
  ms.at(-1)?.buttons?.map((b) => b.text) ?? [];

describe("блок магазина shop.cart", () => {
  it("каталог → карточка → корзина → заказ с номером, строкой и уведомлением", async () => {
    const chat = simChat(spec());
    const cat = await chat.command("start");
    expect(btns(cat)).toEqual(["Капучино · 1 500 ₸", "Круассан · 1 200 ₸"]);
    expect((await chat.press("Капучино · 1 500 ₸"))[0]?.text).toBe("Капучино\n1 500 ₸");
    await chat.press("В корзину");
    await chat.press("Капучино · 1 500 ₸");
    const after = await chat.press("В корзину");
    expect(btns(after)).toContain("🛒 Корзина (2)");
    await chat.press("Круассан · 1 200 ₸");
    await chat.press("В корзину");
    const cart = await chat.press("🛒 Корзина (3)");
    expect(cart[0]?.text).toBe("Капучино × 2 = 3 000 ₸\nКруассан × 1 = 1 200 ₸\nИтого: 4 200 ₸");
    const done = await chat.press("Оформить заказ");
    expect(done.map((m) => m.text)).toEqual(["Заказ №1 принят, сумма 4200 ₸."]);
    expect(chat.outbox.ownerNotes).toEqual(["Заказ №1: Капучино × 2, Круассан × 1, 4200"]);
    const orders = await chat.store.listRows("orders");
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ number: 1, total: 4200, currency: "KZT", status: "new" });
  });

  it("номера заказов у разных покупателей не повторяются", async () => {
    const a = simChat(spec(), { chatId: "a" });
    const b = simChat(spec(), { chatId: "b", store: a.store });
    for (const c of [a, b]) {
      await c.command("start");
      await c.press("Круассан · 1 200 ₸");
      await c.press("В корзину");
      await c.press("🛒 Корзина (1)");
      await c.press("Оформить заказ");
    }
    expect((await a.store.listRows("orders")).map((o) => o.number)).toEqual([1, 2]);
  });

  it("изменившаяся цена не проходит по старой: покупатель видит новую корзину", async () => {
    const chat = simChat(spec());
    await chat.command("start");
    await chat.press("Капучино · 1 500 ₸");
    await chat.press("В корзину");
    await chat.press("🛒 Корзина (1)");
    chat.store.tables.get("products")![0]!.price = 1700;
    const out = await chat.press("Оформить заказ");
    expect(out[0]?.text).toBe(
      "Цены или наличие изменились, проверьте корзину.\nКапучино × 1 = 1 700 ₸\nИтого: 1 700 ₸",
    );
    expect(await chat.store.listRows("orders")).toEqual([]);
    expect((await chat.press("Оформить заказ")).map((m) => m.text)).toEqual([
      "Заказ №1 принят, сумма 1700 ₸.",
    ]);
  });

  it("двойное нажатие «Оформить» создаёт один заказ", async () => {
    const chat = simChat(spec());
    await chat.command("start");
    await chat.press("Капучино · 1 500 ₸");
    await chat.press("В корзину");
    await chat.press("🛒 Корзина (1)");
    await Promise.all([chat.press("Оформить заказ"), chat.press("Оформить заказ")]);
    expect(await chat.store.listRows("orders")).toHaveLength(1);
    expect(chat.outbox.ownerNotes).toHaveLength(1);
  });

  it("очистка корзины и пустой магазин", async () => {
    const chat = simChat(spec());
    await chat.command("start");
    await chat.press("Капучино · 1 500 ₸");
    await chat.press("В корзину");
    await chat.press("🛒 Корзина (1)");
    expect(btns(await chat.press("Очистить"))).toEqual([
      "Капучино · 1 500 ₸",
      "Круассан · 1 200 ₸",
    ]);

    const s = spec();
    s.tables.products!.rows = [];
    const empty = simChat(s);
    expect((await empty.command("start")).map((m) => m.text)).toEqual([
      "Товаров пока нет.",
      "Магазин скоро откроется.",
    ]);
  });
});

function storefrontSpec(): BotSpec {
  const s = spec();
  s.steps.shop = { ...s.steps.shop, params: { storefront: true } } as BotSpec["steps"][string];
  return s;
}
const pick = (items: Array<{ i: string; qty: number }>) => ({
  kind: "web_app" as const,
  data: JSON.stringify({ items }),
});

describe("витрина shop.cart внутри чата", () => {
  it("бот открывает витрину, корзина приходит из неё, оформление в чате", async () => {
    const chat = simChat(storefrontSpec());
    const open = await chat.command("start");
    expect(open.at(-1)?.request).toMatchObject({
      kind: "web_app",
      text: "🛍 Открыть витрину",
      url: "https://app.test/app/sim/store?lang=ru",
    });
    const cart = await chat.event(
      pick([
        { i: "1", qty: 2 },
        { i: "2", qty: 1 },
      ]),
    );
    expect(cart.at(-1)?.text).toBe(
      "Капучино × 2 = 3 000 ₸\nКруассан × 1 = 1 200 ₸\nИтого: 4 200 ₸",
    );
    const done = await chat.press("Оформить заказ");
    expect(done.map((m) => m.text)).toEqual(["Заказ №1 принят, сумма 4200 ₸."]);
  });

  it("цену и название берёт из таблицы, товар без цены и подделку не пропускает", async () => {
    const chat = simChat(storefrontSpec());
    await chat.command("start");
    const cart = await chat.event(
      pick([
        { i: "1", qty: 1 },
        { i: "3", qty: 5 },
      ]),
    );
    expect(cart.at(-1)?.text).toBe("Капучино × 1 = 1 500 ₸\nИтого: 1 500 ₸");
    for (const bad of [
      JSON.stringify({ items: [{ i: "1", qty: 500 }] }),
      JSON.stringify({ items: [{ i: "x; drop", qty: 1 }] }),
      JSON.stringify({
        items: [
          { i: "1", qty: 1 },
          { i: "1", qty: 1 },
        ],
      }),
      "{oops",
    ]) {
      const again = await chat.event({ kind: "web_app", data: bad });
      expect(again.some((m) => m.request?.kind === "web_app")).toBe(true);
    }
    expect(await chat.store.listRows("orders")).toEqual([]);
  });
});

describe("витрина в пробном телефоне", () => {
  it("телефон показывает товары и принимает корзину", async () => {
    const { phoneSession } = await import("@/core/builder/sim/phone");
    const phone = phoneSession(storefrontSpec(), { lang: "ru" });
    await phone.start();
    expect(phone.waits()).toBe("store");
    expect(await phone.store()).toEqual([
      { id: "1", name: "Капучино", price: 1500 },
      { id: "2", name: "Круассан", price: 1200 },
    ]);
    const lines = await phone.pickItems([{ i: "2", qty: 2 }]);
    expect(lines.at(-1)).toMatchObject({
      from: "bot",
      msg: { text: "Круассан × 2 = 2 400 ₸\nИтого: 2 400 ₸" },
    });
  });
});
