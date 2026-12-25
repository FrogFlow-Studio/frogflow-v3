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
