import { describe, expect, it } from "vitest";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

const ru = (s: string) => ({ ru: s });
const spec: BotSpec = {
  specVersion: 1,
  bot: { name: "Лавка", languages: ["ru"], defaultLanguage: "ru" },
  tables: {
    products: {
      label: ru("Товары"),
      fields: {
        name: { type: "text", label: ru("Товар") },
        price: { type: "money", label: ru("Цена") },
        stock: { type: "number", label: ru("Завезли") },
      },
      rows: [
        { name: "Ваза", price: 9000, stock: 2 },
        { name: "Открытка", price: 500, stock: null },
      ],
    },
    orders: {
      label: ru("Заказы"),
      fields: {
        number: { type: "number", label: ru("Номер") },
        status: {
          type: "status",
          label: ru("Статус"),
          options: [
            { value: "new", text: ru("Новый") },
            { value: "cancelled", text: ru("Отменён"), say: ru("Заказ №{row.number} отменён") },
          ],
        },
      },
    },
  },
  start: "shop",
  steps: {
    shop: {
      type: "block",
      block: "shop.cart",
      params: { table: "products", ordersTable: "orders", stock: "stock" },
      next: "thanks",
    },
    thanks: { type: "message", text: ru("Заказ №{order.number}"), next: "end" },
    end: { type: "end" },
  },
};
const PRODUCTS = spec.tables.products!.rows!;
const shop = () => new MemoryStore({ products: PRODUCTS });
const guest = (store: MemoryStore, chatId: string) => simChat(spec, { store, chatId });
async function put(chat: ReturnType<typeof guest>, times: number) {
  await chat.command("start");
  for (let i = 0; i < times; i++) {
    await chat.press("Ваза, 9 000 ₸");
    await chat.press("В корзину");
  }
  await chat.press(`🛒 Корзина (${times})`);
}
const used = (s: MemoryStore) => [...s.claims.keys()].filter((k) => k.startsWith("stock:")).length;

describe("остатки", () => {
  it("описание проходит проверку", () => expect(checkSpec(spec)).toMatchObject({ ok: true }));

  it("последние штуки достаются одному, второму бот говорит, сколько осталось", async () => {
    const store = shop();
    const [a, b] = [guest(store, "1"), guest(store, "2")];
    await put(a, 2);
    await put(b, 1);
    expect((await a.press("Оформить заказ"))[0]!.text).toMatch(/^Заказ №/);
    const [m] = await b.press("Оформить заказ");
    expect(m!.text).toContain("Ваза: закончилось");
    expect(await store.listRows("orders")).toHaveLength(1);
    expect(used(store)).toBe(2);
  });

  it("двое сразу не продают одну штуку дважды", async () => {
    const store = shop();
    const chats = ["1", "2", "3"].map((id) => guest(store, id));
    for (const c of chats) await put(c, 1);
    await Promise.all(chats.map((c) => c.press("Оформить заказ")));
    expect(await store.listRows("orders")).toHaveLength(2);
    expect(used(store)).toBe(2);
  });

  it("двойное нажатие «Оформить» не списывает лишнего", async () => {
    const store = shop();
    const a = guest(store, "1");
    await put(a, 1);
    const data = a.outbox.sent.at(-1)!.buttons!.find((x) => x.text === "Оформить заказ")!.data!;
    await Promise.all([1, 2].map(() => a.engine.process({ kind: "callback", chatId: "1", data })));
    const orders = await store.listRows("orders");
    expect(orders).toHaveLength(1);
    expect(used(store)).toBe(1);
  });

  it("отмена заказа возвращает товар, повторно её уже не сделать", async () => {
    const store = shop();
    const a = guest(store, "1");
    await put(a, 2);
    await a.press("Оформить заказ");
    const id = String((await store.listRows("orders"))[0]!.id);
    const set = (status: string) =>
      a.engine.process({ kind: "row_set", chatId: "1", table: "orders", id, set: { status } });
    expect(await set("cancelled")).toMatchObject({ changed: true });
    expect(a.outbox.sent.at(-1)!.text).toBe("Заказ №1 отменён");
    expect(used(store)).toBe(0);
    // Товар мог уже уйти другому: вернуть отменённый заказ в работу нельзя.
    expect(await set("new")).toMatchObject({ changed: false });
  });

  it("в карточке видно остаток, закончившееся в корзину не кладётся", async () => {
    const store = shop();
    const [a, b] = [guest(store, "1"), guest(store, "2")];
    await b.command("start");
    expect((await b.press("Ваза, 9 000 ₸"))[0]!.text).toContain("Осталось: 2");
    await put(a, 2);
    await a.press("Оформить заказ");
    await b.command("start");
    const [card] = await b.press("Ваза, 9 000 ₸ (закончилось)");
    expect(card!.buttons!.map((x) => x.text)).not.toContain("В корзину");
    await b.command("start");
    expect((await b.press("Открытка, 500 ₸"))[0]!.text).not.toContain("Осталось");
  });
});
