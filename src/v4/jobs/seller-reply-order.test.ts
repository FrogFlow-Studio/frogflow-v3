import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openCase, type QueuedNotification } from "../core/cases/cases";
import { sellerReply } from "../core/depth";
import { saveProduct } from "../core/platform";
import { claimOffer, createOffer } from "../seller/offers";
import { pgliteV4, v4Db } from "../test/pg";
import { notificationLine } from "./notify";

/**
 * Разбор 16.3 (099): ответ продавца покупателю шёл «Продавец: …» без номера
 * заказа. Покупатель с двумя заказами не понимал, о каком речь. Теперь номер
 * заказа дела — в уведомлении и в строке.
 */
const A = "acacacac-0000-4000-8000-00000000c163";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("ответ продавца с номером заказа (16.3)", () => {
  it("дело по заказу — в уведомлении номер, строка «Продавец · Заказ №…: текст»", async () => {
    const p = await saveProduct(db(), { botId: A, title: "Гайд", kind: "file", priceMinor: 1000 });
    if (!p.ok) throw new Error(p.code);
    const buyer = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [A])
    ).rows[0]!.id;
    const offer = await createOffer(db(), {
      botId: A,
      buyerId: buyer,
      productIds: [p.value],
      mode: "live",
    });
    if (!offer.ok) throw new Error(offer.reason);
    const order = await claimOffer(db(), {
      botId: A,
      buyerId: buyer,
      offerId: offer.offer.offerId,
    });
    if (!order.ok) throw new Error(order.reason);
    const c = await openCase(db(), {
      botId: A,
      kind: "seller_request",
      dedupeKey: "q163",
      by: "test",
      buyerId: buyer,
      orderId: order.orderId,
    });
    if (!c.ok) throw new Error(c.code);
    const r = await sellerReply(db(), {
      botId: A,
      caseId: c.value.caseId,
      text: "Отправили сегодня",
      by: "admin:owner",
    });
    expect(r).toEqual({ ok: true, value: true });
    const n = (
      await pg.query<{ params: Record<string, unknown> }>(
        "select params from v4.notifications where bot_id = $1 and kind = 'seller_reply'",
        [A],
      )
    ).rows[0]!;
    expect(n.params.order_no).toBe(order.orderNo);
    const line = notificationLine(
      {
        id: 1,
        botId: A,
        audience: "buyer",
        kind: "seller_reply",
        caseId: c.value.caseId,
        orderId: order.orderId,
        params: n.params,
      } satisfies QueuedNotification,
      "ru",
    );
    expect(line).toBe(`Продавец · Заказ №${order.orderNo}: Отправили сегодня`);
  });
});
