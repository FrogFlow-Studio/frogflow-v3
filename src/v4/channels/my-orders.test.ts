import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { placeOrder } from "../core/platform";
import type { CheckoutShop } from "./checkout-card";
import { legacyPayload } from "./shop-hook";
import { emptyMemory, shopTurn } from "./shop-turn";
import type { ShopTurnInput } from "./turn/memory";
import { MY_ORDERS } from "./words";

/**
 * «Мои заказы» в чате (150, вопрос 16): быстрый вопрос Instagram «Мои заказы» и
 * «Как оплатить» — последние 3 заказа с состоянием и кнопками; заказов нет —
 * честно и каталог. Кнопка заказа открывает его карточку.
 */

const A = "dddddddd-0000-4000-8000-000000000150";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [],
  payMethods: [],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

type Turn = Awaited<ReturnType<typeof shopTurn>>;
const text = (r: Turn) => (r.delivery && "card" in r.delivery ? r.delivery.card.text : "");
const buttons = (r: Turn) =>
  r.delivery && "card" in r.delivery ? r.delivery.card.buttons.map((b) => b.data) : [];

function chat(chatId: string) {
  let memory = emptyMemory();
  return async (tap: ShopTurnInput["tap"]) => {
    const r = await shopTurn(db(), {
      botId: A,
      channel: "instagram",
      chatId,
      shop,
      memory,
      tap,
    });
    memory = r.memory;
    return r;
  };
}

describe("«Мои заказы» (150)", () => {
  it("быстрые вопросы Instagram ведут в список заказов", () => {
    expect(legacyPayload("IB:orders")).toBe("myorders");
    expect(legacyPayload("IB:pay")).toBe("myorders");
  });

  it("заказов нет — честно и каталог; есть — строки с состоянием и кнопки заказов", async () => {
    const say = chat("ig150");
    const empty = await say({ kind: "button", data: "myorders" });
    expect(text(empty).startsWith(MY_ORDERS.none.ru)).toBe(true);

    const buyer = (
      await pg.query<{ buyer_id: string }>(
        "select buyer_id from v4.buyer_channels where bot_id = $1 and external_id = 'ig150'",
        [A],
      )
    ).rows[0]!.buyer_id;
    const product = (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Курс', 'file', 500000) returning id`,
        [A],
      )
    ).rows[0]!.id;
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const o = await placeOrder(db(), {
        botId: A,
        buyerId: buyer,
        country: "KZ",
        productIds: [product],
        by: "bot",
      });
      if (!o.ok) throw new Error(o.code);
      ids.push(o.value.id);
    }
    await pg.query("select v4.cancel_by_buyer($1, $2, (select no from v4.orders where id = $3))", [
      A,
      buyer,
      ids[3],
    ]);

    const list = await say({ kind: "button", data: "myorders" });
    const lines = text(list).split("\n");
    expect(lines[0]).toBe(MY_ORDERS.head.ru);
    expect(lines).toHaveLength(4);
    expect(lines[1]).toMatch(/^№\d+ · 5000\.00 KZT · отменён$/);
    expect(lines[2]).toMatch(/ждёт оплаты$/);
    // В Direct три кнопки: заказы важнее «Каталога» (его откроет слово «каталог»).
    expect(buttons(list)).toEqual([`order:${ids[3]}`, `order:${ids[2]}`, `order:${ids[1]}`]);

    const card = await say({ kind: "button", data: `order:${ids[2]}` });
    const no = (await pg.query<{ no: number }>("select no from v4.orders where id = $1", [ids[2]]))
      .rows[0]!.no;
    expect(text(card)).toContain(String(no));
  });
});
