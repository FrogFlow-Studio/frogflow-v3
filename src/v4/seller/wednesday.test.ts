import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ShopCard } from "../channels/card";
import { createOrder } from "../core/money/money";
import { sellerNotifyKind } from "../jobs/notify";
import {
  aiTalks,
  mineTalks,
  needsRemindConfirm,
  staffDesk,
  waitingTalks,
} from "../screens/talk-filters";
import { pgliteV4, v4Db } from "../test/pg";
import { invoiceCard, issueChatInvoice, payChatInvoice } from "./chat-invoice";
import { claimDaySummary } from "./day-summary";
import { fillQuickReply } from "./quick-replies";

/**
 * Среда: счёт доходит до подставного, повтор и обрыв молчат, оплата пишет книгу
 * раньше «оплачено», итог дня — продавцу один раз, поиск находит телефон, @ник
 * и номер платежа. Модель не включается.
 */
const A = "a1750000-0000-4000-8000-000000000175";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
});
afterAll(async () => pg?.close());

describe("счёт в чат", () => {
  it("подставной получил сумму и «Оплатить»; повтор и обрыв вторую карточку не шлют", async () => {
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
    const seen: ShopCard[] = [];
    const post = async (card: ShopCard) => {
      seen.push(card);
      return "sent" as const;
    };
    const first = await issueChatInvoice(
      db(),
      {
        botId: A,
        orderId: order.value.id,
        chatId: "chat-1",
        amountMinor: 150000,
        currency: "KZT",
        servedBy: "v4",
      },
      post,
    );
    expect(first).toEqual({ ok: true, sent: true, repeat: false });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.text).toContain("1500.00 KZT");
    expect(seen[0]!.text).not.toContain("отправлен");
    expect(seen[0]!.buttons[0]?.label).toBe("Оплатить");
    const again = await issueChatInvoice(
      db(),
      {
        botId: A,
        orderId: order.value.id,
        chatId: "chat-1",
        amountMinor: 150000,
        currency: "KZT",
        servedBy: "v4",
      },
      post,
    );
    expect(again).toMatchObject({ sent: false, repeat: true });
    expect(seen).toHaveLength(1);
    let calls = 0;
    const broken = await issueChatInvoice(
      db(),
      {
        botId: A,
        orderId: order.value.id,
        chatId: "chat-2",
        amountMinor: 150000,
        currency: "KZT",
        servedBy: "v4",
      },
      async () => {
        calls += 1;
        return "unknown" as const;
      },
    );
    expect(broken).toMatchObject({ sent: false, repeat: false });
    const retry = await issueChatInvoice(
      db(),
      {
        botId: A,
        orderId: order.value.id,
        chatId: "chat-2",
        amountMinor: 150000,
        currency: "KZT",
        servedBy: "v4",
      },
      async () => {
        calls += 1;
        return "sent" as const;
      },
    );
    expect(retry).toMatchObject({ repeat: true });
    expect(calls).toBe(1);
    // Точно не ушло (failed) — заявка снята, следующий счёт уходит (12.7).
    const args = {
      botId: A,
      orderId: order.value.id,
      chatId: "chat-3",
      amountMinor: 150000,
      currency: "KZT",
      servedBy: "v4",
    };
    const refused = await issueChatInvoice(db(), args, async () => "failed" as const);
    expect(refused).toMatchObject({ sent: false, repeat: false });
    const second = await issueChatInvoice(db(), args, async () => "sent" as const);
    expect(second).toEqual({ ok: true, sent: true, repeat: false });
    const skipped = await issueChatInvoice(
      db(),
      {
        botId: A,
        orderId: order.value.id,
        chatId: "chat-3",
        amountMinor: 150000,
        currency: "KZT",
        servedBy: "v2",
      },
      post,
    );
    expect(skipped).toEqual({ ok: false, code: "not_v4" });
    expect(seen).toHaveLength(1);
    const paid = await payChatInvoice(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 150000,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-8841",
      by: "seller",
    });
    if (!paid.ok) throw new Error(paid.code);
    expect(paid.card.text.startsWith("Оплачено")).toBe(true);
    const twice = await payChatInvoice(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 150000,
      currency: "KZT",
      method: "transfer",
      externalRef: "pay-8841",
      by: "seller",
    });
    if (!twice.ok) throw new Error(twice.code);
    expect(twice.entryId).toBe(paid.entryId);
    const rows = await pg.query<{ n: number }>(
      "select count(*)::int as n from v4.ledger where order_id = $1 and kind = 'payment'",
      [order.value.id],
    );
    expect(rows.rows[0]!.n).toBe(1);
    for (const lang of ["kk", "en", "uz"] as const)
      expect(
        invoiceCard({ amountMinor: 100, currency: "KZT", orderId: order.value.id, lang })
          .buttons[0],
      ).toMatchObject({ label: expect.any(String), data: `paynow:${order.value.id}` });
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
  });
});

describe("итог дня и фильтры", () => {
  it("в тихие часы ждёт, повтор молчит, покупателю текст не адресован", async () => {
    await db().call("set_seller_quiet", {
      p_bot_id: A,
      p_from: 22,
      p_to: 8,
      p_away_until: null,
    });
    const night = await claimDaySummary(db(), { botId: A, now: new Date("2026-12-09T18:30:00Z") });
    expect(night).toEqual({ audience: "seller", send: false, reason: "quiet" });
    expect(
      (await pg.query("select 1 from v4.morning_digests where bot_id = $1", [A])).rows,
    ).toHaveLength(0);
    await db().call("set_seller_quiet", {
      p_bot_id: A,
      p_from: null,
      p_to: null,
      p_away_until: null,
    });
    const day = await claimDaySummary(db(), { botId: A, now: new Date() });
    expect(day.audience).toBe("seller");
    if (!day.send) throw new Error(day.reason);
    expect(day.text).toContain("Итог дня");
    const again = await claimDaySummary(db(), { botId: A, now: new Date() });
    expect(again).toEqual({ audience: "seller", send: false, reason: "repeat" });
  });

  it("быстрый ответ, фильтры, роли и галочка", () => {
    expect(fillQuickReply("Здравствуйте", { name: "Мария", orderNo: 4 })).toBe("Здравствуйте");
    expect(fillQuickReply("{name}, заказ {order}", { name: "Мария", orderNo: 4 })).toBe(
      "Мария, заказ 4",
    );
    const rows = [
      { id: "anna:1", owner: "seller" as const, waiting: true },
      { id: "bot:1", owner: "bot" as const, waiting: false },
    ];
    expect(waitingTalks(rows).map((r) => r.id)).toEqual(["anna:1"]);
    expect(mineTalks(rows, "anna").map((r) => r.id)).toEqual(["anna:1"]);
    expect(aiTalks(rows, false)).toEqual({ rows: [], modelOff: true });
    expect(needsRemindConfirm(1)).toBe(false);
    expect(needsRemindConfirm(3)).toBe(true);
    expect(staffDesk("manager")).toMatchObject({
      talks: true,
      billing: false,
      paymentDetails: false,
    });
    expect(staffDesk("curator").money).toBe(false);
    expect(staffDesk("warehouse").broadcast).toBe(false);
    expect(staffDesk("accountant").buyerNames).toBe(false);
    expect(sellerNotifyKind("receipt_decided")).toBe("receipts");
    expect(sellerNotifyKind("lesson_open")).toBeNull();
  });
});
