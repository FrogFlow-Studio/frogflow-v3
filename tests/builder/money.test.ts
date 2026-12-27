import { describe, expect, it } from "vitest";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

const ru = (s: string) => ({ ru: s });
type Params = Record<string, unknown>;

/** Лавка: корзина, расчёт, перевод на карту, спасибо. */
function lavka(terms: Params, pay: Params = {}): BotSpec {
  return {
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
        rows: [{ name: "Ваза", price: 10000, stock: 3 }],
      },
      promo: {
        label: ru("Промокоды"),
        fields: {
          code: { type: "text", label: ru("Код") },
          percent: { type: "number", label: ru("Скидка, %") },
          amount: { type: "money", label: ru("Скидка суммой") },
          limit: { type: "number", label: ru("Сколько раз") },
          until: { type: "date", label: ru("До какого дня") },
        },
        rows: [
          { code: "Лето", percent: 20, amount: null, limit: 1, until: null },
          { code: "OLD", percent: 20, amount: null, limit: null, until: "2026-01-01" },
          { code: "FREE", percent: 100, amount: null, limit: null, until: null },
        ],
      },
    },
    start: "shop",
    steps: {
      shop: {
        type: "block",
        block: "shop.cart",
        params: { table: "products", stock: "stock" },
        next: "terms",
      },
      terms: {
        type: "block",
        block: "pay.terms",
        params: { amount: "{order.total}", ...terms },
        next: "pay",
        onFail: "oops",
      },
      pay: {
        type: "block",
        block: "pay.transfer",
        params: {
          product: "order",
          title: ru("Заказ №{order.number}"),
          amount: "{bill.now}",
          to: "Kaspi +7 700",
          ...pay,
        },
        next: "wait",
        onFail: "oops",
      },
      wait: { type: "end", text: ru("Ждём продавца.") },
      oops: { type: "end", text: ru("Не вышло.") },
      paid: {
        type: "message",
        text: ru("Спасибо!"),
        buttons: [
          { text: ru("Ещё"), go: "shop" },
          {
            text: ru("Мой клуб"),
            go: "wait",
            when: { var: "buyer", field: "n", op: "gt", value: 0 },
          },
        ],
      },
    },
    payments: { onPaid: "paid", table: "payments" },
  } as BotSpec;
}

const NOW = new Date("2026-12-27T06:00:00Z");
function room(spec: BotSpec) {
  const store = new MemoryStore({
    products: spec.tables.products!.rows!,
    promo: spec.tables.promo!.rows!,
  });
  let at = NOW;
  return {
    store,
    later: (min: number) => (at = new Date(at.getTime() + min * 60_000)),
    guest: (chatId = "1") => simChat(spec, { store, chatId, now: () => at }),
  };
}
type Guest = ReturnType<ReturnType<typeof room>["guest"]>;
async function order(chat: Guest) {
  await chat.command("start");
  await chat.press("Ваза, 10 000 ₸");
  await chat.press("В корзину");
  await chat.press("🛒 Корзина (1)");
  return chat.press("Оформить заказ");
}
const last = (out: Array<{ text: string }>) => out.at(-1)!.text;
const one = async (s: MemoryStore, table: string) => (await s.listRows(table))[0]!;
const stock = (s: MemoryStore) => [...s.claims.keys()].filter((k) => k.startsWith("stock:")).length;
const codes = (s: MemoryStore) => [...s.claims.keys()].filter((k) => /^(promo|gift):/.test(k));

describe("расчёт заказа: pay.terms", () => {
  it("описание проходит проверку", () => {
    expect(checkSpec(lavka({ promo: "promo", prepay: 30 }))).toMatchObject({ ok: true });
  });

  it("скидка, доставка с адресом, промокод и чаевые складываются в одну сумму", async () => {
    const r = room(
      lavka({
        discountPercent: 10,
        discountFrom: 5000,
        delivery: [
          { text: ru("Самовывоз"), price: 0 },
          { text: ru("Курьер"), price: 1500, ask: "address" },
        ],
        promo: "promo",
        tips: [5, 10],
      }),
    );
    const chat = r.guest();
    const out = await order(chat);
    expect(out[0]!.buttons!.map((b) => b.text)).toEqual([
      "Самовывоз, бесплатно",
      "Курьер, 1 500 ₸",
    ]);
    expect(last(await chat.press("Курьер, 1 500 ₸"))).toContain("адрес");
    expect(last(await chat.send("Абая 10"))).toContain("промокод");
    expect(last(await chat.send("нет такого"))).toContain("Такого кода нет");
    expect(last(await chat.send("old"))).toContain("больше не действует");
    expect(last(await chat.send(" лето "))).toContain("чаевые");
    const done = await chat.press("10%");
    // 10 000 − 10 % = 9 000, − 20 % = 7 200, + 1 500 доставка, + 720 чаевые.
    expect(done[0]!.text).toBe(
      [
        "Заказ: 10 000 ₸",
        "Скидка: −2 800 ₸",
        "Курьер: 1 500 ₸",
        "Чаевые: 720 ₸",
        "Итого: 9 420 ₸",
      ].join("\n"),
    );
    expect(done[1]!.text).toContain("9 420 ₸");
    expect(await one(r.store, "orders")).toMatchObject({
      status: "new",
      total: 9420,
      delivery: "Курьер",
      address: "Абая 10",
      tip: 720,
      code: "ЛЕТО",
    });
    await chat.press("Перевод сделан");
    expect(last(await chat.owner("own:paid:1"))).toBe("Спасибо!");
    expect(await one(r.store, "orders")).toMatchObject({ status: "paid" });
    expect(await one(r.store, "payments")).toMatchObject({ amount: 9420, status: "paid" });
  });

  it("ничего не включено: сразу счёт, лишнего бот не пишет", async () => {
    const out = await order(room(lavka({})).guest());
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toContain("10 000 ₸");
  });

  it("точка на карте годится как адрес", async () => {
    const r = room(lavka({ delivery: [{ text: ru("Курьер"), price: 500, ask: "address" }] }));
    const chat = r.guest();
    await order(chat);
    await chat.event({ kind: "location", lat: 43.2, lng: 76.9 });
    expect((await one(r.store, "orders")).address).toBe("https://maps.google.com/?q=43.2,76.9");
  });
});

describe("промокод", () => {
  it("последний достаётся одному, второй узнаёт об этом и ничего не платит", async () => {
    const r = room(lavka({ promo: "promo" }));
    const [a, b] = [r.guest("1"), r.guest("2")];
    await order(a);
    await order(b);
    const [x, y] = await Promise.all([a.send("ЛЕТО"), b.send("ЛЕТО")]);
    const got = [last(x), last(y)].sort();
    expect(got[0]).toBe("Не вышло.");
    expect(got[1]).toContain("8 000 ₸");
    expect(await r.store.listRows("invoices")).toHaveLength(1);
  });

  it("второй раз тот же клиент код не потратит, даже без предела", async () => {
    const r = room(lavka({ promo: "promo" }));
    const chat = r.guest();
    await order(chat);
    expect((await chat.send("free")).map((m) => m.text)).toContain("Спасибо!");
    await order(chat);
    expect(last(await chat.send("free"))).toContain("уже использован");
  });

  it("код на всю сумму: денег не ждём, заказ оплачен, в журнале ноль", async () => {
    const r = room(lavka({ promo: "promo" }));
    const chat = r.guest();
    await order(chat);
    expect(last(await chat.send("FREE"))).toBe("Спасибо!");
    expect(await one(r.store, "orders")).toMatchObject({ status: "paid" });
    expect(await one(r.store, "payments")).toMatchObject({
      amount: 0,
      provider: "code",
      code: "FREE",
      status: "paid",
    });
    expect(chat.outbox.ownerMessages.at(-1)!.text).toContain("FREE");
  });

  it("новый заказ с тем же кодом закрывает прошлый неоплаченный счёт и возвращает товар", async () => {
    const r = room(lavka({ promo: "promo" }));
    const chat = r.guest();
    await order(chat);
    await chat.send("лето");
    await order(chat);
    expect(last(await chat.send("лето"))).toContain("8 000 ₸");
    expect((await r.store.listRows("invoices")).map((i) => i.status)).toEqual(["expired", "open"]);
    expect((await r.store.listRows("orders")).map((o) => o.status)).toEqual(["cancelled", "new"]);
    expect(stock(r.store)).toBe(1);
  });
});

describe("предоплата и остаток", () => {
  it("клиент платит часть, продавец закрывает остаток одной кнопкой", async () => {
    const r = room(lavka({ prepay: 30 }));
    const chat = r.guest();
    const out = await order(chat);
    expect(out[0]!.text).toContain("Сейчас: 3 000 ₸\nОстаток: 7 000 ₸");
    await chat.press("Перевод сделан");
    await chat.owner("own:paid:1");
    expect(await one(r.store, "orders")).toMatchObject({ status: "prepaid", rest: 7000 });
    expect(chat.outbox.ownerMessages.at(-1)).toMatchObject({
      buttons: [{ text: "Остаток получен", data: "own:rest:1" }],
    });
    await Promise.all([
      chat.engine.ownerAction("own:rest:1", "5"),
      chat.engine.ownerAction("own:rest:1", "6"),
    ]);
    expect(await one(r.store, "orders")).toMatchObject({ status: "paid", rest: 0 });
    expect((await r.store.listRows("payments")).map((p) => p.amount)).toEqual([3000, 7000]);
    expect(chat.outbox.sent.filter((m) => m.text.includes("оплачен полностью"))).toHaveLength(1);
  });
});

describe("неоплаченный счёт", () => {
  const pay = { remindAfter: 60, cancelAfter: 180 };

  it("бот напоминает один раз, потом отменяет: товар и код свободны", async () => {
    const r = room(lavka({ promo: "promo" }, pay));
    const chat = r.guest();
    await order(chat);
    await chat.send("лето");
    expect(await chat.runJobs()).toEqual([]);
    r.later(61);
    const [m] = await chat.runJobs();
    expect(m!.text).toContain("8 000 ₸ ещё не оплачен");
    expect(m!.text).toContain("Kaspi +7 700");
    expect(m!.buttons![0]!.data).toBe("k:1");
    expect(await chat.runJobs()).toEqual([]);
    r.later(120);
    expect(last(await chat.runJobs())).toContain("отменён");
    expect(await one(r.store, "invoices")).toMatchObject({ status: "expired" });
    expect(await one(r.store, "orders")).toMatchObject({ status: "cancelled" });
    expect(stock(r.store)).toBe(0);
    expect(codes(r.store)).toEqual([]);
  });

  it("клиент сказал, что перевёл: ни напоминания, ни отмены", async () => {
    const r = room(lavka({}, pay));
    const chat = r.guest();
    await order(chat);
    await chat.press("Перевод сделан");
    r.later(500);
    expect(await chat.runJobs()).toEqual([]);
    expect(await one(r.store, "orders")).toMatchObject({ status: "new" });
  });

  it("оплатил вовремя: дальше тишина", async () => {
    const r = room(lavka({}, pay));
    const chat = r.guest();
    await order(chat);
    await chat.owner("own:paid:1");
    r.later(500);
    expect(await chat.runJobs()).toEqual([]);
  });

  it("деньги после отмены: запись «late» в журнале и записка продавцу, выдачи нет", async () => {
    const r = room(lavka({}, pay));
    const chat = r.guest();
    await order(chat);
    r.later(500);
    await chat.runJobs();
    const out = await chat.pay({ paymentId: "p1", amount: 10000, invoiceId: "1" });
    expect(out).toEqual([]);
    expect(await one(r.store, "payments")).toMatchObject({ amount: 10000, status: "late" });
    expect(await one(r.store, "orders")).toMatchObject({ status: "cancelled" });
    expect(chat.outbox.ownerMessages.at(-1)!.text).toContain("заказ уже отменён");
    expect(await chat.engine.checkInvoice("1", "1", 10000, "KZT")).toBe(false);
  });
});

describe("возврат", () => {
  const back = (amount: number, was = 0) =>
    ({ kind: "refund", paymentId: "transfer-1", provider: "kaspi", amount, was, by: "5" }) as const;
  async function paid() {
    const r = room(lavka({}));
    const chat = r.guest();
    await order(chat);
    await chat.owner("own:paid:1");
    return { r, chat };
  }

  it("полный: минус в журнале, заказ возвращён, клиент узнаёт один раз", async () => {
    const { r, chat } = await paid();
    const out = await chat.event(back(10000));
    expect(out.map((m) => m.text)).toEqual(["Продавец оформил вам возврат 10 000 ₸."]);
    expect(await chat.event(back(10000))).toEqual([]);
    expect(await r.store.listRows("payments")).toEqual([
      expect.objectContaining({ amount: 10000, refunded: 10000, status: "paid" }),
      expect.objectContaining({ amount: -10000, status: "refund", confirmed_by: "5" }),
    ]);
    expect(await one(r.store, "orders")).toMatchObject({ status: "refunded" });
  });

  it("частичный: двойное нажатие не возвращает дважды, больше оплаченного нельзя", async () => {
    const { r, chat } = await paid();
    await Promise.all([
      chat.engine.process({ ...back(4000), chatId: "1" }),
      chat.engine.process({ ...back(4000), chatId: "1" }),
    ]);
    await chat.event(back(7000, 4000));
    expect((await r.store.listRows("payments")).map((p) => p.amount)).toEqual([10000, -4000]);
    expect(await one(r.store, "orders")).toMatchObject({ status: "paid" });
  });

  it("кнопка «только оплатившим» появляется после оплаты и уходит после возврата", async () => {
    const { chat } = await paid();
    const names = () => chat.outbox.sent.at(-1)!.buttons?.map((b) => b.text);
    expect(names()).toEqual(["Ещё", "Мой клуб"]);
    await chat.event(back(10000));
    const s = lavka({});
    s.start = "paid";
    const again = simChat(s, { store: chat.store, chatId: "1" });
    expect((await again.command("start"))[0]!.buttons!.map((b) => b.text)).toEqual(["Ещё"]);
  });
});

describe("сертификаты", () => {
  function withGifts(): BotSpec {
    const s = lavka({ gifts: "gifts" });
    s.tables.gifts = {
      label: ru("Сертификаты"),
      fields: {
        code: { type: "text", label: ru("Код") },
        left: { type: "money", label: ru("Остаток") },
      },
    };
    s.links = { gift: { go: "buy" } } as BotSpec["links"];
    s.steps.buy = {
      type: "block",
      block: "pay.transfer",
      params: {
        product: "gift",
        title: ru("Сертификат"),
        amount: 15000,
        to: "Kaspi +7 700",
        onPaid: "issue",
      },
      next: "wait",
      onFail: "oops",
    };
    s.steps.issue = {
      type: "block",
      block: "gift.issue",
      params: { days: 30 },
      next: "wait",
      onFail: "oops",
    };
    return s;
  }

  it("куплен один, тратится частями другим клиентом, больше остатка не даёт", async () => {
    const spec = withGifts();
    expect(checkSpec(spec)).toMatchObject({ ok: true });
    const r = room(spec);
    const [giver, friend] = [r.guest("1"), r.guest("2")];
    await giver.command("start", "gift");
    await giver.press("Перевод сделан");
    const sent = await giver.owner("own:paid:1");
    const gift = await one(r.store, "gifts");
    expect(gift).toMatchObject({
      amount: 15000,
      left: 15000,
      until: "2027-01-26",
      status: "active",
    });
    expect(sent[0]!.text).toContain(`Код: ${String(gift.code)}`);

    await order(friend);
    expect(last(await friend.send(String(gift.code)))).toBe("Спасибо!");
    expect(await one(r.store, "gifts")).toMatchObject({ left: 5000, status: "active" });

    await order(friend);
    const out = await friend.send(String(gift.code).toLowerCase());
    expect(out[0]!.text).toContain("Сертификат: −5 000 ₸\nИтого: 5 000 ₸");
    // Пока счёт не оплачен, сертификат занят: второй клиент его не потратит.
    await order(giver);
    expect(last(await giver.send(String(gift.code)))).toContain("в другом неоплаченном заказе");
    await friend.owner("own:paid:3");
    expect(await one(r.store, "gifts")).toMatchObject({ left: 0, status: "used" });
    expect(last(await giver.send(String(gift.code)))).toContain("уже использован");
  });
});

describe("подписка Звёздами", () => {
  it("каждое списание продлевает доступ, повтор того же события ничего не делает", async () => {
    const s = lavka({});
    s.start = "sub";
    s.steps.sub = {
      type: "block",
      block: "pay.invoice",
      params: { product: "club", title: ru("Клуб"), amount: 100, currency: "XTR", monthly: true },
      next: "wait",
      onFail: "oops",
    };
    const r = room(s);
    const chat = r.guest();
    await chat.command("start");
    expect(chat.outbox.invoices[0]).toMatchObject({ id: "1", monthly: true });
    const pay = (paymentId: string) =>
      chat.pay({ paymentId, amount: 100, currency: "XTR", provider: "stars", invoiceId: "1" });
    expect(last(await pay("c1"))).toBe("Спасибо!");
    expect(await pay("c1")).toEqual([]);
    expect(await chat.engine.checkInvoice("1", "1", 100, "XTR")).toBe(true);
    expect(last(await pay("c2"))).toBe("Спасибо!");
    expect((await r.store.listRows("payments")).map((p) => p.status)).toEqual(["paid", "paid"]);
  });
});
