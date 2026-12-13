import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { runV4Cron } from "@/v4/jobs/cron.server";
import { remindV4WebOrders, type WebUnpaid } from "@/v4/jobs/web-remind";
import { placeOnV4 } from "./web-place";

/**
 * Заказ с сайта магазина v4 (155): имя и почта из формы — покупателю v4, а через
 * 3 часа без оплаты — одно письмо со ссылкой на заказ (пара v3 web-remind).
 * Настоящий Postgres, роль магазина.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000015a1";
const H = 3_600_000;
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
let product: string;
let n = 0;

async function order(email: string | null, name = "Аня") {
  const r = await placeOnV4(
    db(),
    A,
    `web_mail_${++n}`,
    [{ product_id: product, quantity: 1 }],
    "KZ",
    {
      claimId: `m${n}`,
      contact: { name, phone: null },
      email,
    },
  );
  if (!r.ok || !("via" in r)) throw new Error(JSON.stringify(r));
  return r.orderId;
}

const buyerOf = async (orderId: string) =>
  (
    await pg.query<{ name: string | null; email: string | null; by: string }>(
      `select b.name, b.email, o.created_by by from v4.orders o
         join v4.buyers b on b.bot_id = o.bot_id and b.id = o.buyer_id where o.id = $1`,
      [orderId],
    )
  ).rows[0]!;

function outbox() {
  const sent: { order: WebUnpaid; hoursLeft: number }[] = [];
  return {
    sent,
    shop: {
      send: async (o: WebUnpaid, hoursLeft: number) => {
        sent.push({ order: o, hoursLeft });
        return { ok: true };
      },
    },
  };
}

const remind = (shop: Parameters<typeof remindV4WebOrders>[2], at: number) =>
  remindV4WebOrders(db(), A, shop, { now: new Date(at), deadline: Date.now() + 60_000 });

const clearMails = () => pg.query("delete from v4.order_mails");

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  product = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Гайд', 'file', 500000) returning id",
      [A],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

describe("сайт → v4: имя и почта покупателя", () => {
  it("имя и почта из формы записаны покупателю, заказ создан сайтом", async () => {
    const id = await order(" Anya@Example.COM ", "  Аня Ким ");
    expect(await buyerOf(id)).toEqual({ name: "Аня Ким", email: "anya@example.com", by: "web" });
  });

  it("вошёл через Telegram — заказ на его покупателя из бота, имя из Telegram не затёрто", async () => {
    const b = (
      await pg.query<{ id: string }>(
        "insert into v4.buyers (bot_id, name) values ($1, 'Тимур') returning id",
        [A],
      )
    ).rows[0]!.id;
    await pg.query(
      "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', '777', $2)",
      [A, b],
    );
    const r = await placeOnV4(db(), A, "tg_777", [{ product_id: product, quantity: 1 }], "KZ", {
      claimId: "tg1",
      contact: { name: "С сайта", phone: null },
      email: "t@example.com",
    });
    if (!r.ok || !("via" in r)) throw new Error(JSON.stringify(r));
    const row = (
      await pg.query<{ buyer_id: string }>("select buyer_id from v4.orders where id = $1", [
        r.orderId,
      ])
    ).rows[0]!;
    expect(row.buyer_id).toBe(b);
    expect(await buyerOf(r.orderId)).toEqual({ name: "Тимур", email: "t@example.com", by: "web" });
  });

  it("неверная почта не роняет заказ и не пишется", async () => {
    const id = await order("not-an-email");
    expect(await buyerOf(id)).toMatchObject({ name: "Аня", email: null });
  });
});

describe("письмо через 3 часа без оплаты (155)", () => {
  it("одно письмо на заказ: через 3 часа — да, повтор — нет", async () => {
    await pg.query("delete from v4.order_mails");
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 't', closed_at = now()",
    );
    const id = await order("buyer@example.com");
    const box = outbox();
    expect(await remind(box.shop, Date.now() + 2 * H)).toEqual({ sent: 0, failed: 0 });
    expect(await remind(box.shop, Date.now() + 4 * H)).toEqual({ sent: 1, failed: 0 });
    expect(box.sent.map((s) => [s.order.id, s.order.email, s.order.dueMinor])).toEqual([
      [id, "buyer@example.com", 500000],
    ]);
    // Заказ v4 живёт 7 суток: в письме — сколько осталось до отмены.
    expect(box.sent[0]!.hoursLeft).toBeGreaterThan(100);
    expect(await remind(box.shop, Date.now() + 5 * H)).toEqual({ sent: 0, failed: 0 });
    expect(box.sent).toHaveLength(1);
  });

  it("позже 20 часов, без почты, отменённый и с чеком на проверке — не пишем", async () => {
    await clearMails();
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 't', closed_at = now() where status = 'open'",
    );
    await order(null);
    const cancelled = await order("c@example.com");
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 't', closed_at = now() where id = $1",
      [cancelled],
    );
    const box = outbox();
    expect(await remind(box.shop, Date.now() + 21 * H)).toEqual({ sent: 0, failed: 0 });
    expect(await remind(box.shop, Date.now() + 4 * H)).toEqual({ sent: 0, failed: 0 });

    const withReceipt = await order("r@example.com");
    const { submitReceiptForTest } = await receiptHelper();
    await submitReceiptForTest(withReceipt);
    expect(await remind(box.shop, Date.now() + 4 * H)).toEqual({ sent: 0, failed: 0 });
  });

  it("письмо не ушло — отметка с причиной, повтора нет", async () => {
    await clearMails();
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 't', closed_at = now() where status = 'open'",
    );
    const id = await order("f@example.com");
    let calls = 0;
    const shop = {
      send: async () => {
        calls++;
        return { ok: false, error: "SMTP 550" };
      },
    };
    expect(await remind(shop, Date.now() + 4 * H)).toEqual({ sent: 0, failed: 1 });
    expect(await remind(shop, Date.now() + 5 * H)).toEqual({ sent: 0, failed: 0 });
    expect(calls).toBe(1);
    expect(
      (await pg.query("select failed, sent_to from v4.order_mails where order_id = $1", [id])).rows,
    ).toEqual([{ failed: "SMTP 550", sent_to: "f@example.com" }]);
  });

  it("крон v4: шаг tick пишет только магазинам, которым есть чем писать", async () => {
    await clearMails();
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 't', closed_at = now() where status = 'open'",
    );
    await order("tick@example.com");
    const box = outbox();
    const base = {
      db: pgliteV4(pg),
      botIds: [A],
      shops: async () => [],
      appUrl: "https://frogflow.tech/",
      operator: null,
      now: () => Date.now() + 4 * H,
    };
    const off = await runV4Cron("tick", { ...base, webMail: async () => null });
    expect(off).toMatchObject({ webMailed: 0, webMailFailed: 0 });
    const on = await runV4Cron("tick", { ...base, webMail: async () => box.shop });
    expect(on).toMatchObject({ webMailed: 1, webMailFailed: 0 });
    expect(box.sent.map((s) => s.order.email)).toEqual(["tick@example.com"]);
  });
});

/** Чек к заказу — как его присылает покупатель (ждёт проверки продавца). */
async function receiptHelper() {
  return {
    submitReceiptForTest: async (orderId: string) => {
      await pg.query(
        `insert into v4.receipts (bot_id, order_id, storage_path, fingerprint, amount_minor)
         select bot_id, id, 'r.jpg', repeat('f', 64), total_minor from v4.orders where id = $1`,
        [orderId],
      );
    },
  };
}
