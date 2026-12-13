import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { recordPayment } from "./money/money";
import { pgliteV4, v4Db } from "../test/pg";
import { productRenewDays, setRenewDays } from "./renewals";
import { notificationButtons, notificationLine } from "../jobs/notify";
import type { QueuedNotification } from "./cases/cases";

/**
 * Товары-подписки (123, этап 9.3), как в v3: через срок после оплаченного заказа —
 * одно напоминание продлить; не раньше срока, не ночью, не после нового заказа,
 * не после «Не напоминать»; неоплаченный заказ не считается.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a123";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);
let product = "";
let n = 0;
const DAY = 86_400_000;
// 12:00 по Алматы (UTC+5).
const NOON = new Date("2026-12-20T07:00:00Z");

async function paidOrder(at: Date, paid = true) {
  const buyerId = await touchBuyer(db(), {
    botId: A,
    channel: "telegram",
    externalId: `r-${++n}`,
    country: "KZ",
  });
  const o = await placeOrder(db(), {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [product],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  await pg.query("update v4.orders set created_at = $2 where id = $1", [
    o.value.id,
    at.toISOString(),
  ]);
  if (paid) {
    const p = await recordPayment(db(), {
      botId: A,
      orderId: o.value.id,
      amountMinor: o.value.totalMinor,
      currency: o.value.currency,
      method: "kaspi",
      externalRef: `pay-${o.value.id}`,
      by: "test",
    });
    if (!p.ok) throw new Error(p.code);
  }
  return { buyerId, orderId: o.value.id };
}

async function queue(now: Date) {
  const r = await svc().call("queue_renewals", { p_bot_id: A, p_now: now.toISOString() });
  return Number(r[0]?.queue_renewals);
}

async function reminders(buyerId: string) {
  const r = await pg.query<{ n: number }>(
    "select count(*)::int n from v4.notifications where bot_id = $1 and kind = 'renew_remind' and params->>'buyer_id' = $2",
    [A, buyerId],
  );
  return r.rows[0]!.n;
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const p = await saveProduct(db(), {
    botId: A,
    title: "Корм на месяц",
    kind: "file",
    priceMinor: 100_000,
  });
  if (!p.ok) throw new Error(p.code);
  product = p.value;
}, 60_000);
afterAll(async () => pg.close());

describe("срок подписки", () => {
  it("7–365 дней или выключено", async () => {
    expect(await setRenewDays(db(), { botId: A, productId: product, days: 3 })).toEqual({
      ok: false,
      code: "bad_days",
    });
    expect(await setRenewDays(db(), { botId: A, productId: product, days: 30 })).toEqual({
      ok: true,
      days: 30,
    });
    expect(await productRenewDays(db(), A, product)).toBe(30);
  });
});

describe("напоминание продлить", () => {
  it("через срок — одно, повтор прогона не двоит; раньше срока и ночью — нет", async () => {
    const early = await paidOrder(new Date(NOON.getTime() - 20 * DAY));
    const due = await paidOrder(new Date(NOON.getTime() - 31 * DAY));
    expect(await queue(new Date("2026-12-20T18:00:00Z"))).toBe(0); // 23:00 в Алматы
    await queue(NOON);
    await queue(NOON);
    expect(await reminders(due.buyerId)).toBe(1);
    expect(await reminders(early.buyerId)).toBe(0);
  });

  it("неоплаченный, слишком старый и с новым заказом — без напоминания", async () => {
    const unpaid = await paidOrder(new Date(NOON.getTime() - 31 * DAY), false);
    const old = await paidOrder(new Date(NOON.getTime() - 40 * DAY));
    const again = await paidOrder(new Date(NOON.getTime() - 32 * DAY));
    const o = await placeOrder(db(), {
      botId: A,
      buyerId: again.buyerId,
      country: "KZ",
      productIds: [product],
      by: "bot",
    });
    expect(o.ok).toBe(true);
    await queue(NOON);
    expect(await reminders(unpaid.buyerId)).toBe(0);
    expect(await reminders(old.buyerId)).toBe(0);
    expect(await reminders(again.buyerId)).toBe(0);
  });

  it("«Не напоминать» — больше не ставится; текст и кнопки на языке покупателя", async () => {
    const x = await paidOrder(new Date(NOON.getTime() - 33 * DAY));
    const stop = await db().call("renew_stop", {
      p_bot_id: A,
      p_buyer_id: x.buyerId,
      p_product_id: product,
    });
    expect(stop[0]?.renew_stop).toBe(true);
    await queue(NOON);
    expect(await reminders(x.buyerId)).toBe(0);

    const q = {
      audience: "buyer",
      kind: "renew_remind",
      orderId: x.orderId,
      params: { product_id: product, title: "Корм на месяц", days: 30 },
    } as unknown as QueuedNotification;
    expect(notificationLine(q, "ru")).toContain("Пора продлить «Корм на месяц»: прошло 30 дн.");
    expect(notificationButtons(q, "kk").map((b) => b.data)).toEqual([
      `open:${product}`,
      `renewoff:${product}`,
    ]);
  });
});
