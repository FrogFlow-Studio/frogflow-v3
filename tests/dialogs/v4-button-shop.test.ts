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
    memory = turned.memory;

    const product = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      shopBase: "https://shop.test/s/demo",
      tap: { kind: "button", data: `open:${secondId}` },
    });
    expect(product.delivery?.op).toBe("edit");
    const card = product.delivery?.op === "edit" ? product.delivery.card : null;
    expect(card?.text).toContain("100.00 KZT");
    expect(card?.buttons.some((b) => b.data.startsWith("offer:"))).toBe(true);
    expect(card?.buttons.some((b) => b.webAppUrl?.includes(secondId))).toBe(true);
    const offer = card?.buttons.find((b) => b.data.startsWith("offer:"))?.data ?? "";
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

    const again = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory,
      tap: { kind: "button", data: offer },
    });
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
    expect(human.delivery?.op === "edit" && human.delivery.card.text).toContain("Оплачено");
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
});
