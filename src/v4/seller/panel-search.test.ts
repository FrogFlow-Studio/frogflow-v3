import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOrder, recordPayment } from "../core/money/money";
import { sellerNotifyKind } from "../jobs/notify";
import { aiTalks } from "../screens/talk-filters";
import { pgliteV4, v4Db } from "../test/pg";
import { fillQuickReply } from "./quick-replies";

/**
 * Поиск панели находит телефон, @ник и номер платежа; фильтры и галочки.
 * Модель не включается. (Счёт в чат удалён: напоминание о неоплаченных —
 * v4RemindUnpaidFn, оплату пишет шлюз или продавец через record_payment, 35.3.)
 */
const A = "a1750000-0000-4000-8000-000000000175";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
});
afterAll(async () => pg?.close());

describe("поиск панели", () => {
  it("находит покупателя по телефону и @нику, заказ — по номеру платежа", async () => {
    const buyer = (
      await pg.query<{ id: string }>(
        "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', 'Мария') returning id",
        [A],
      )
    ).rows[0]!.id;
    const product = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Ручка', 'file', 150000) returning id",
        [A],
      )
    ).rows[0]!.id;
    const order = await createOrder(db(), {
      botId: A,
      buyerId: buyer,
      country: "KZ",
      productIds: [product],
      by: "seller",
    });
    if (!order.ok) throw new Error(order.code);
    const paid = await recordPayment(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 150000,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-8841",
      by: "seller",
    });
    if (!paid.ok) throw new Error(paid.code);
    await pg.query(
      "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', '+77001112233', $2), ($1, 'instagram', '@anna', $2)",
      [A, buyer],
    );
    const phone = (
      await db().call("panel_search", { p_bot_id: A, p_q: "+77001112233", p_limit: 5 })
    )[0]?.panel_search as { buyers: { id: string }[] };
    const nick = (await db().call("panel_search", { p_bot_id: A, p_q: "@anna", p_limit: 5 }))[0]
      ?.panel_search as { buyers: { id: string }[] };
    const pay = (await db().call("panel_search", { p_bot_id: A, p_q: "pay-8841", p_limit: 5 }))[0]
      ?.panel_search as { orders: { order_id: string }[] };
    expect(phone.buyers.some((b) => b.id === buyer)).toBe(true);
    expect(nick.buyers.some((b) => b.id === buyer)).toBe(true);
    expect(pay.orders.some((o) => o.order_id === order.value.id)).toBe(true);

    // 134: заказ «по любому слову» — телефон покупателя, товар в заказе, трек-номер.
    await pg.query(
      "insert into v4.shipments (bot_id, order_id, number, track_key, created_by) values ($1, $2, 'CDEK-55120', 't1', 'seller')",
      [A, order.value.id],
    );
    const orders = async (q: string) =>
      (
        (await db().call("panel_search", { p_bot_id: A, p_q: q, p_limit: 5 }))[0]?.panel_search as {
          orders: { order_id: string }[];
        }
      ).orders.map((o) => o.order_id);
    expect(await orders("1112233")).toContain(order.value.id);
    expect(await orders("ручк")).toContain(order.value.id);
    expect(await orders("cdek-551")).toContain(order.value.id);
    expect(await orders("ру")).not.toContain(order.value.id); // два знака — только имя покупателя
    expect(await orders("Карандаш")).toEqual([]);
  });

  it("чужой магазин по телефону и треку не находится", async () => {
    const B = "b1750000-0000-4000-8000-000000000175";
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [B]);
    const r = (
      await pgliteV4(pg, { botId: B }).call("panel_search", {
        p_bot_id: B,
        p_q: "CDEK-55120",
        p_limit: 5,
      })
    )[0]?.panel_search as { orders: unknown[] };
    expect(r.orders).toEqual([]);
  });
});

describe("фильтры", () => {
  it("быстрый ответ, фильтры, роли и галочка", () => {
    expect(fillQuickReply("Здравствуйте", { name: "Мария", orderNo: 4 })).toBe("Здравствуйте");
    expect(fillQuickReply("{name}, заказ {order}", { name: "Мария", orderNo: 4 })).toBe(
      "Мария, заказ 4",
    );
    const rows = [
      { id: "anna:1", owner: "seller" as const, waiting: true },
      { id: "bot:1", owner: "bot" as const, waiting: false },
    ];
    expect(aiTalks(rows, false)).toEqual({ rows: [], modelOff: true });
    expect(sellerNotifyKind("receipt_decided")).toBe("receipts");
    expect(sellerNotifyKind("lesson_open")).toBeNull();
  });
});
