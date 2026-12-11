import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordPayment } from "@/v4/core/money/money";
import { advanceFulfillment, saveProduct } from "@/v4/core/platform";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { emptyMemory, shopTurn, type ShopMemory } from "@/v4/channels/shop-turn";
import type { CheckoutShop } from "@/v4/channels/checkout-card";

/**
 * Золотой путь магазина на кнопках, без модели. Откуда: план v4 «боты на
 * кнопках» — каталог, товар, оплата и выдача одними нажатиями; слово
 * «оплачено» на карточке только после строки книги; повтор чека и повтор
 * «Купить» не двоят запись.
 */

const A = "cccccccc-0000-4000-8000-000000000030";

const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "kaspi", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

let pg: PGlite;
let secondId = "";
const db = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const first = await saveProduct(db(), {
    botId: A,
    title: "Палитра",
    kind: "file",
    priceMinor: 5_000,
    description: "",
  });
  const second = await saveProduct(db(), {
    botId: A,
    title: "Тетрадь",
    kind: "file",
    priceMinor: 10_000,
    description: "",
  });
  if (!first.ok || !second.ok) throw new Error("товар");
  secondId = second.value;
}, 60_000);
afterAll(async () => pg.close());

function hold(turn: { memory: ShopMemory; delivery: { op: string } | null }): ShopMemory {
  if (turn.delivery?.op === "send") return { ...turn.memory, messageId: "m1" };
  return turn.memory;
}

describe("диалог v4: магазин на кнопках", () => {
  it("каталог, покупка и карточка читают книгу; повтор не двоит заказ и чек", async () => {
    let memory = emptyMemory();
    const opened = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "start" },
    });
    expect(opened.delivery?.op).toBe("send");
    expect(opened.delivery?.op === "send" && opened.delivery.card.text.startsWith("1/")).toBe(true);
    memory = hold(opened);

    const turned = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "button", data: "nav:1" },
    });
    expect(turned.delivery).toMatchObject({ op: "edit", messageId: "m1" });
    expect(turned.delivery?.op === "edit" && turned.delivery.card.text).toContain("Тетрадь");
    const back = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory: turned.memory,
      tap: { kind: "button", data: "nav:0" },
    });
    expect(back.delivery).toMatchObject({ op: "edit", messageId: "m1" });
    expect(back.delivery?.op === "edit" && back.delivery.card.text).toContain("Палитра");
    const paging = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    expect(paging.rows[0]!.n).toBe(0);
    memory = back.memory;

    await pg.query("update v4.products set photo_paths = array['note.jpg'] where id = $1", [
      secondId,
    ]);
    const product = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      shopBase: "https://shop.test/s/demo",
      appUrl: "https://app.test",
      tap: { kind: "button", data: `open:${secondId}` },
    });
    expect(product.delivery?.op).toBe("edit");
    const card = product.delivery?.op === "edit" ? product.delivery.card : null;
    expect(card?.text).toContain("100.00 KZT");
    expect(card?.photoUrl).toMatch(/^https:\/\/app\.test\/api\/img\//);
    expect(card?.buttons.map((b) => b.label)).toEqual(["Купить", "Назад", "Открыть"]);
    expect(card?.buttons[2]?.webAppUrl).toContain(secondId);
    expect(card?.buttons.some((b) => b.data.startsWith("offer:"))).toBe(true);
    const offer = card?.buttons.find((b) => b.data.startsWith("offer:"))?.data ?? "";
    const held = await pg.query<{ hours: number }>(
      `select round(extract(epoch from (expires_at - created_at)) / 3600)::int as hours
         from v4.offers where bot_id = $1 and id = $2`,
      [A, offer.slice(6)],
    );
    expect(held.rows[0]!.hours).toBe(72);
    memory = product.memory;

    const before = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    expect(before.rows[0]!.n).toBe(0);

    let step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "button", data: offer },
    });
    expect(step.delivery?.op === "edit" && step.delivery.card.screen).toBe("checkout");
    expect(step.delivery?.op === "edit" && step.delivery.card.text).toMatch(
      /^.+ — \d+\.\d{2} [A-Z]{3}\n\nЯзык$/,
    );
    expect(step.delivery?.op === "edit" && step.delivery.card.text).not.toMatch(/телефон/i);
    for (const data of ["lang:ru", "country:KZ", "pay:kaspi"]) {
      step = await shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: "77",
        shop,
        memory: step.memory,
        tap: { kind: "button", data },
      });
    }
    expect(step.delivery?.op).toBe("edit");
    const unpaid = step.delivery?.op === "edit" ? step.delivery.card.text : "";
    expect(unpaid).toContain("Не оплачено");
    expect(unpaid).not.toContain("Оплачено");
    memory = step.memory;
    const orderId = memory.orderId;
    expect(orderId).toBeTruthy();

    let again = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "button", data: offer },
    });
    for (let i = 0; i < 6; i++) {
      again = await shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: "77",
        shop,
        memory: again.memory,
        tap: { kind: "button", data: offer },
      });
    }
    expect(again.memory.orderId).toBe(orderId);
    const orders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    expect(orders.rows[0]!.n).toBe(1);

    const bytes = new TextEncoder().encode("фото чека");
    const receipt = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "photo", bytes },
    });
    expect(receipt.delivery?.op === "edit" && receipt.delivery.card.text).toContain("Не оплачено");
    await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "photo", bytes },
    });
    const receipts = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.receipts where bot_id = $1",
      [A],
    );
    expect(receipts.rows[0]!.n).toBe(1);

    const half = await recordPayment(db(), {
      botId: A,
      orderId: orderId!,
      amountMinor: 5_000,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-half",
      by: "gateway",
    });
    if (!half.ok) throw new Error(half.code);
    const midEvents = await pg.query<{ kind: string }>(
      "select kind from v4.order_events where order_id = $1 and kind in ('payment', 'paid') order by id",
      [orderId],
    );
    expect(midEvents.rows.map((r) => r.kind)).toEqual(["payment"]);
    const deposit = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "refresh" },
    });
    const depositText = deposit.delivery?.op === "edit" ? deposit.delivery.card.text : "";
    expect(depositText).toContain("Задаток");
    expect(depositText).not.toContain("Оплачено");

    const rest = await recordPayment(db(), {
      botId: A,
      orderId: orderId!,
      amountMinor: 5_000,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-rest",
      by: "gateway",
    });
    if (!rest.ok) throw new Error(rest.code);
    await recordPayment(db(), {
      botId: A,
      orderId: orderId!,
      amountMinor: 5_000,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-rest",
      by: "gateway",
    });
    const paidEvents = await pg.query<{ kind: string }>(
      "select kind from v4.order_events where order_id = $1 and kind in ('payment', 'paid') order by id",
      [orderId],
    );
    expect(paidEvents.rows.map((r) => r.kind)).toEqual(["payment", "payment", "paid"]);
    const ledger = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.ledger where order_id = $1 and currency = 'KZT'",
      [orderId],
    );
    expect(ledger.rows[0]!.n).toBe(2);

    await recordPayment(db(), {
      botId: A,
      orderId: orderId!,
      amountMinor: 100,
      currency: "USD",
      method: "transfer",
      externalRef: "pay-usd",
      by: "gateway",
    });
    const paid = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "refresh" },
    });
    const paidText = paid.delivery?.op === "edit" ? paid.delivery.card.text : "";
    expect(paidText).toContain("Оплачено");
    expect(paidText).toContain("USD");
    const mismatch = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'currency_mismatch' and order_id = $2",
      [A, orderId],
    );
    expect(mismatch.rows[0]!.n).toBe(1);
    await recordPayment(db(), {
      botId: A,
      orderId: orderId!,
      amountMinor: 50,
      currency: "USD",
      method: "transfer",
      externalRef: "pay-usd-2",
      by: "gateway",
    });
    const mismatchAgain = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'currency_mismatch' and order_id = $2",
      [A, orderId],
    );
    expect(mismatchAgain.rows[0]!.n).toBe(1);
    const extra = await recordPayment(db(), {
      botId: A,
      orderId: orderId!,
      amountMinor: 100,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-over",
      by: "gateway",
    });
    if (!extra.ok) throw new Error(extra.code);
    const overEvents = await pg.query<{ kind: string }>(
      "select kind from v4.order_events where order_id = $1 and kind = 'overpaid'",
      [orderId],
    );
    expect(overEvents.rows).toHaveLength(1);
    const over = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "refresh" },
    });
    const overText = over.delivery?.op === "edit" ? over.delivery.card.text : "";
    expect(overText).toContain("Переплата");
    expect(overText).toContain("USD");
    expect(overText).not.toContain("Оплачено");

    const stepped = await advanceFulfillment(db(), {
      botId: A,
      orderId: orderId!,
      step: "accepted",
      by: "seller",
    });
    if (!stepped.ok) throw new Error(stepped.code);
    const handed = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "refresh" },
    });
    expect(handed.delivery).toMatchObject({ op: "edit", messageId: "m1" });
    expect(handed.delivery?.op === "edit" && handed.delivery.card.text).toContain("Принят");

    const voice = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "voice" },
    });
    expect(voice.delivery?.op).toBe("send");
    expect(voice.delivery?.op === "send" && voice.delivery.card.text).toContain("адрес");
    expect(voice.delivery?.op === "send" && voice.delivery.card.buttons).toEqual([]);
    const reaction = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "reaction" },
    });
    expect(reaction.delivery).toBeNull();
    expect(reaction.silent).toBe(true);

    const human = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "button", data: "human" },
    });
    expect(human.delivery?.op === "edit" && human.delivery.card.text).toContain("Переплата");
    expect(human.delivery?.op === "edit" && human.delivery.card.buttons.map((b) => b.data)).toEqual(
      ["cart", "back", "human"],
    );
    const shelf = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory: human.memory,
      tap: { kind: "button", data: "cart" },
    });
    expect(shelf.delivery).toMatchObject({ op: "edit", messageId: "m1" });
    expect(shelf.delivery?.op === "edit" && shelf.delivery.card.screen).toBe("catalog");
    const chat = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory: human.memory,
      tap: { kind: "text", text: "алло, вы тут?" },
    });
    expect(chat.silent).toBe(true);
    expect(chat.delivery).toBeNull();
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'handoff'",
      [A],
    );
    expect(cases.rows[0]!.n).toBe(1);
    const still = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    expect(still.rows[0]!.n).toBe(1);
  });

  it("в Direct карточка без ссылки окна и не больше трёх кнопок", async () => {
    const opened = await shopTurn(db(), {
      botId: A,
      channel: "instagram",
      chatId: "ig-1",
      shop,
      memory: emptyMemory(),
      shopBase: "https://shop.test/s/demo",
      tap: { kind: "button", data: `open:${secondId}` },
    });
    const card = opened.delivery?.op === "send" ? opened.delivery.card : null;
    expect(card?.buttons.length).toBeLessThanOrEqual(3);
    expect(card?.buttons.some((b) => b.webAppUrl)).toBe(false);
    expect(card?.buttons.some((b) => b.data.startsWith("offer:"))).toBe(true);
  });

  it("магазин без окна продаёт из чата, WhatsApp режет ссылку", async () => {
    const chat = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "plain",
      shop,
      memory: emptyMemory(),
      appUrl: "https://app.test",
      tap: { kind: "button", data: `open:${secondId}` },
    });
    const plain = chat.delivery?.op === "send" ? chat.delivery.card : null;
    expect(plain?.buttons.map((b) => b.label)).toEqual(["Купить", "Назад"]);
    expect(plain?.buttons.some((b) => b.webAppUrl)).toBe(false);
    expect(plain?.photoUrl).toMatch(/^https:\/\/app\.test\/api\/img\//);
    const wa = await shopTurn(db(), {
      botId: A,
      channel: "whatsapp",
      chatId: "wa-1",
      shop,
      memory: emptyMemory(),
      shopBase: "https://shop.test/s/demo",
      tap: { kind: "button", data: `open:${secondId}` },
    });
    const card = wa.delivery?.op === "send" ? wa.delivery.card : null;
    expect(card?.buttons.length).toBeLessThanOrEqual(3);
    expect(card?.buttons.some((b) => b.webAppUrl)).toBe(false);
    expect(card?.buttons.some((b) => b.label === "Купить")).toBe(true);
  });

  it("ранняя дата не принимается, адрес одним сообщением ложится в заказ", async () => {
    const physical: CheckoutShop = {
      ...shop,
      physical: true,
      zones: [{ id: "center", label: { ru: "Центр", kk: "Орталық", en: "Centre", uz: "Markaz" } }],
      dates: ["2026-11-01", "2026-12-20"],
      minDate: "2026-12-01",
    };
    const before = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    let step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "phy",
      shop: physical,
      memory: emptyMemory(),
      tap: { kind: "button", data: `open:${secondId}` },
    });
    const offer =
      step.delivery?.op === "send"
        ? (step.delivery.card.buttons.find((b) => b.data.startsWith("offer:"))?.data ?? "")
        : "";
    step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "phy",
      shop: physical,
      memory: hold(step),
      tap: { kind: "button", data: offer },
    });
    for (const data of ["lang:ru", "country:KZ", "pay:kaspi", "get:delivery"]) {
      step = await shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: "phy",
        shop: physical,
        memory: step.memory,
        tap: { kind: "button", data },
      });
    }
    expect(step.delivery?.op === "edit" && step.delivery.card.text).toBe("Дата");
    expect(
      step.delivery?.op === "edit" && step.delivery.card.buttons.map((b) => b.data),
    ).not.toContain("date:2026-11-01");
    step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "phy",
      shop: physical,
      memory: step.memory,
      tap: { kind: "button", data: "date:2026-11-01" },
    });
    expect(step.delivery?.op === "edit" && step.delivery.card.text).toBe("Дата");
    const mid = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    expect(mid.rows[0]!.n).toBe(before.rows[0]!.n);
    for (const data of ["date:2026-12-20", "zone:center"]) {
      step = await shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: "phy",
        shop: physical,
        memory: step.memory,
        tap: { kind: "button", data },
      });
    }
    expect(step.delivery?.op === "edit" && step.delivery.card.text).toContain("адрес");
    step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "phy",
      shop: physical,
      memory: step.memory,
      tap: { kind: "text", text: "Абая 1, открытка маме" },
    });
    // Телефон для курьера (разбор 11.5) — последний шаг доставки.
    expect(step.delivery?.op === "edit" && step.delivery.card.text).toBe(
      "Напишите телефон для курьера.",
    );
    step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "phy",
      shop: physical,
      memory: step.memory,
      tap: { kind: "text", text: "8 701 000 00 00" },
    });
    expect(step.delivery?.op).toBe("edit");
    const row = await pg.query<{ on: string; zone: string; address: string }>(
      `select fulfill_on::text as on, fulfill_zone as zone, fulfill_address as address
         from v4.orders where id = $1`,
      [step.memory.orderId],
    );
    expect(row.rows[0]).toEqual({
      on: "2026-12-20",
      zone: "center",
      address: "Абая 1, открытка маме",
    });
  });

  it("пока продавец пишет, текст молчит, оплата и корзина живые", async () => {
    let step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "hand",
      shop,
      memory: emptyMemory(),
      tap: { kind: "button", data: `open:${secondId}` },
    });
    const offer =
      step.delivery?.op === "send"
        ? (step.delivery.card.buttons.find((b) => b.data.startsWith("offer:"))?.data ?? "")
        : "";
    step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "hand",
      shop,
      memory: hold(step),
      tap: { kind: "button", data: offer },
    });
    step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "hand",
      shop,
      memory: step.memory,
      tap: { kind: "button", data: "human" },
    });
    const quiet = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "hand",
      shop,
      memory: step.memory,
      tap: { kind: "text", text: "алло" },
    });
    expect(quiet.silent).toBe(true);
    const voice = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "hand",
      shop,
      memory: step.memory,
      tap: { kind: "voice" },
    });
    expect(voice.delivery?.op === "send" && voice.delivery.card.text).toContain("адрес");
    const reaction = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "hand",
      shop,
      memory: step.memory,
      tap: { kind: "reaction" },
    });
    expect(reaction.delivery).toBeNull();
    step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "hand",
      shop,
      memory: step.memory,
      tap: { kind: "button", data: "lang:ru" },
    });
    // Страна одна — сразу оплата.
    expect(step.delivery?.op === "edit" && step.delivery.card.text).toBe("Оплата");
    expect(
      step.delivery?.op === "edit" &&
        step.delivery.card.buttons.some((b) => b.data === "pay:kaspi"),
    ).toBe(true);
    step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "hand",
      shop,
      memory: step.memory,
      tap: { kind: "button", data: "pay:kaspi" },
    });
    expect(step.memory.orderId).toBeTruthy();
    expect(step.delivery?.op === "edit" && step.delivery.card.text).toContain("Не оплачено");
    const back = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "hand",
      shop,
      memory: step.memory,
      tap: { kind: "button", data: "back" },
    });
    expect(back.delivery?.op === "edit" && back.delivery.card.screen).toBe("catalog");
    const orders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1 and id = $2",
      [A, step.memory.orderId],
    );
    expect(orders.rows[0]!.n).toBe(1);
  });

  it("карточка оформления говорит на языке кнопки", async () => {
    // Страна одна — шаг страны пропускается, следующий шаг «Оплата» на языке кнопки.
    const country: Record<string, string> = {
      ru: "Оплата",
      kk: "Төлем",
      en: "Payment",
      uz: "To'lov",
    };
    for (const lang of ["ru", "kk", "en", "uz"]) {
      let step = await shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: `lang-${lang}`,
        shop,
        memory: { ...emptyMemory(), draft: { ...emptyMemory().draft, lang: lang as "ru" } },
        tap: { kind: "start" },
      });
      // Каталог страницей (9.8): два товара — одна страница, язык виден в подсказке номеров.
      const hint = step.delivery?.op === "send" ? step.delivery.card.text.split("\n").at(-1) : "";
      expect(hint).toContain(
        { ru: "номера", kk: "нөмірлерін", en: "numbers", uz: "raqamlarini" }[lang],
      );
      step = await shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: `lang-${lang}`,
        shop,
        memory: hold(step),
        tap: { kind: "button", data: `open:${secondId}` },
      });
      const offer =
        step.delivery?.op === "edit"
          ? (step.delivery.card.buttons.find((b) => b.data.startsWith("offer:"))?.data ?? "")
          : "";
      expect(step.delivery?.op === "edit" && step.delivery.card.buttons[0]?.label).toBe(
        { ru: "Купить", kk: "Сатып алу", en: "Buy", uz: "Sotib olish" }[lang],
      );
      step = await shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: `lang-${lang}`,
        shop,
        memory: step.memory,
        tap: { kind: "button", data: offer },
      });
      step = await shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: `lang-${lang}`,
        shop,
        memory: step.memory,
        tap: { kind: "button", data: `lang:${lang}` },
      });
      expect(step.delivery?.op === "edit" && step.delivery.card.text).toBe(country[lang]);
    }
  });
});
