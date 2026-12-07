import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openCase } from "../core/cases/cases";
import { closeOrder, createOrder, recordPayment, refund } from "../core/money/money";
import { pgliteV4, v4Db } from "../test/pg";
import { giftText, issueGift, moneyFace, redeemGift } from "./gifts";
import { publishNiche } from "./niches";

/**
 * Пятница: сертификат гасится один раз, бонус только у оплаченного,
 * покупатель предзаказа видит «задаток».
 */
const A = "a1770000-0000-4000-8000-000000000177";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  await pg.query(
    "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Курс', 'file', 100000)",
    [A],
  );
}, 60_000);
afterAll(async () => pg?.close());

async function buyer(name: string): Promise<string> {
  const row = await pg.query<{ id: string }>(
    "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', $2) returning id",
    [A, name],
  );
  return row.rows[0]!.id;
}

async function orderOf(buyerId: string): Promise<string> {
  const product = await pg.query<{ id: string }>("select id from v4.products where bot_id = $1", [
    A,
  ]);
  const order = await createOrder(db(), {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [product.rows[0]!.id],
    by: "seller",
  });
  if (!order.ok) throw new Error(order.code);
  return order.value.id;
}

describe("пятница", () => {
  it("сертификат один раз, чужой код не гасится, магазин не на v4 ничего не пишет", async () => {
    const owner = await buyer("Айгерим");
    const other = await buyer("Чужой");
    const issued = await issueGift(db(), {
      botId: A,
      code: "GIFT1",
      faceMinor: 500000,
      currency: "KZT",
      buyerId: owner,
      servedBy: "v4",
    });
    expect(issued.ok && issued.id).toBeTruthy();
    for (const lang of ["ru", "kk", "en", "uz"] as const)
      expect(
        giftText({ code: "GIFT1", faceMinor: 500000, balanceMinor: 500000, currency: "KZT", lang }),
      ).toContain("5000.00");
    const order = await orderOf(owner);
    const outsider = await redeemGift(db(), {
      botId: A,
      code: "GIFT1",
      orderId: order,
      buyerId: other,
      servedBy: "v4",
    });
    expect(outsider).toEqual({ ok: true, amountMinor: 0 });
    const first = await redeemGift(db(), {
      botId: A,
      code: "GIFT1",
      orderId: order,
      buyerId: owner,
      servedBy: "v4",
    });
    const second = await redeemGift(db(), {
      botId: A,
      code: "GIFT1",
      orderId: order,
      buyerId: owner,
      servedBy: "v4",
    });
    // Заказ на 1000.00 из сертификата на 5000.00: списано 1000.00, сумма заказа 0,
    // остаток сертификата 4000.00, в истории заказа событие «gift» (100).
    expect(first).toEqual({ ok: true, amountMinor: 100000 });
    expect(second).toEqual({ ok: true, amountMinor: 0 });
    const rows = await pg.query("select count(*)::int n from v4.gift_redemptions");
    expect(rows.rows[0]).toEqual({ n: 1 });
    const o = await pg.query<{ total: number; gift: number }>(
      "select total_minor::int total, gift_discount_minor::int gift from v4.orders where id = $1",
      [order],
    );
    expect(o.rows[0]).toEqual({ total: 0, gift: 100000 });
    const left = await pg.query<{ b: number }>(
      "select balance_minor::int b from v4.gift_codes where bot_id = $1 and code = 'GIFT1'",
      [A],
    );
    expect(left.rows[0]!.b).toBe(400000);
    const ev = await pg.query<{ amount: string }>(
      "select detail->>'amount_minor' amount from v4.order_events where order_id = $1 and kind = 'gift'",
      [order],
    );
    expect(ev.rows).toEqual([{ amount: "100000" }]);
    const skipped = await issueGift(db(), {
      botId: A,
      code: "NO",
      faceMinor: 100,
      currency: "KZT",
      buyerId: null,
      servedBy: "v2",
    });
    expect(skipped).toEqual({ ok: false, code: "not_v4" });
  });

  it("сертификат: отмена неоплаченного заказа возвращает остаток, другая валюта и оплаченный — мимо (100)", async () => {
    const who = await buyer("Возврат");
    await issueGift(db(), {
      botId: A,
      code: "back-1",
      faceMinor: 60000,
      currency: "KZT",
      buyerId: null,
      servedBy: "v4",
    });
    await issueGift(db(), {
      botId: A,
      code: "USD-1",
      faceMinor: 1000,
      currency: "USD",
      buyerId: null,
      servedBy: "v4",
    });
    const order = await orderOf(who);
    const usd = await redeemGift(db(), {
      botId: A,
      code: "USD-1",
      orderId: order,
      buyerId: who,
      servedBy: "v4",
    });
    expect(usd).toEqual({ ok: true, amountMinor: 0 });
    // Код без учёта регистра и пробелов.
    const used = await redeemGift(db(), {
      botId: A,
      code: " BACK-1 ",
      orderId: order,
      buyerId: who,
      servedBy: "v4",
    });
    expect(used).toEqual({ ok: true, amountMinor: 60000 });
    const total = async () =>
      (
        await pg.query<{ t: number }>("select total_minor::int t from v4.orders where id = $1", [
          order,
        ])
      ).rows[0]!.t;
    expect(await total()).toBe(40000);
    const closed = await closeOrder(db(), {
      botId: A,
      orderId: order,
      status: "cancelled",
      reason: "buyer",
      by: "test",
    });
    expect(closed).toEqual({ ok: true, value: true });
    const back = await pg.query<{ b: number }>(
      "select balance_minor::int b from v4.gift_codes where bot_id = $1 and code = 'back-1'",
      [A],
    );
    expect(back.rows[0]!.b).toBe(60000);
    const returned = await pg.query(
      "select 1 from v4.order_events where order_id = $1 and kind = 'gift_returned'",
      [order],
    );
    expect(returned.rows).toHaveLength(1);
    // Вернувшимся сертификатом снова можно платить — на новый заказ.
    const next = await orderOf(who);
    const again = await redeemGift(db(), {
      botId: A,
      code: "back-1",
      orderId: next,
      buyerId: who,
      servedBy: "v4",
    });
    expect(again).toEqual({ ok: true, amountMinor: 60000 });
  });

  it("предзаказ говорит «задаток», рассрочка закрывается второй записью, отмена возвращает задаток", async () => {
    const who = await buyer("Предзаказ");
    const order = await orderOf(who);
    const deposit = await recordPayment(db(), {
      botId: A,
      orderId: order,
      amountMinor: 40000,
      currency: "KZT",
      method: "transfer",
      externalRef: "dep-1",
      by: "seller",
    });
    if (!deposit.ok) throw new Error(deposit.code);
    const card = moneyFace({
      paidMinor: 40000,
      totalMinor: 100000,
      currency: "KZT",
      paymentRef: "dep-1",
      kind: "deposit",
    });
    expect(card.text.startsWith("Задаток")).toBe(true);
    expect(card.text).not.toContain("Оплачено");
    const rest = await recordPayment(db(), {
      botId: A,
      orderId: order,
      amountMinor: 60000,
      currency: "KZT",
      method: "transfer",
      externalRef: "dep-2",
      by: "seller",
    });
    if (!rest.ok) throw new Error(rest.code);
    const paid = moneyFace({
      paidMinor: 100000,
      totalMinor: 100000,
      currency: "KZT",
      paymentRef: "dep-2",
      kind: "deposit",
    });
    expect(paid.text.startsWith("Оплачено")).toBe(true);
    expect(paid.text).toContain("dep-2");
    const half = moneyFace({
      paidMinor: 50000,
      totalMinor: 100000,
      currency: "KZT",
      paymentRef: "half-1",
      kind: "installment",
      lang: "en",
    });
    expect(half.text).toContain("Left");
    expect(half.text).not.toContain("Paid");
    // Ничего не оплачено и задаток не назначен — выдуманной половины нет (18.5).
    const none = moneyFace({
      paidMinor: 0,
      totalMinor: 100000,
      currency: "KZT",
      paymentRef: null,
      kind: "deposit",
    });
    expect(none.text).not.toMatch(/500(\s|\u00a0)?00|50 000|50000/);
    const set = moneyFace({
      paidMinor: 0,
      totalMinor: 100000,
      currency: "KZT",
      paymentRef: null,
      kind: "deposit",
      depositMinor: 30000,
    });
    expect(set.text.split("\n")).toHaveLength(3);
    expect(set.text.split("\n")[1]).toMatch(/300/);
    expect(none.text.split("\n")).toHaveLength(2);
    const back = await refund(db(), {
      botId: A,
      orderId: order,
      amountMinor: 40000,
      reason: "отмена предзаказа",
      externalRef: "dep-back",
      by: "seller",
    });
    if (!back.ok) throw new Error(String(back.code));
    const ledger = await pg.query<{ kind: string; n: number }>(
      "select kind, count(*)::int n from v4.ledger where order_id = $1 group by kind",
      [order],
    );
    expect(ledger.rows.find((r) => r.kind === "payment")?.n).toBe(2);
    expect(ledger.rows.find((r) => r.kind === "refund")?.n).toBe(1);
  });

  it("шаблон ниши скрыт, пока продавец его не включил; дело канала одно", async () => {
    expect(publishNiche({ sells: false, niche: "beauty" }).ok).toBe(false);
    const draft = publishNiche({ sells: true, niche: "courses" });
    expect(draft.visible).toBe(false);
    await pg.query(
      "insert into v4.products (bot_id, title, kind, base_price_minor, status, archived_at) values ($1, $2, 'file', 100, 'archived', now())",
      [A, draft.title],
    );
    const hidden = await pg.query(
      "select 1 from v4.products where bot_id = $1 and title = $2 and status = 'active'",
      [A, draft.title],
    );
    expect(hidden.rows).toHaveLength(0);
    await pg.query(
      "update v4.products set status = 'active', archived_at = null where bot_id = $1 and title = $2",
      [A, draft.title],
    );
    const shown = await pg.query(
      "select 1 from v4.products where bot_id = $1 and title = $2 and status = 'active'",
      [A, draft.title],
    );
    expect(shown.rows).toHaveLength(1);
    const opened = await openCase(db(), {
      botId: A,
      kind: "channel_down",
      dedupeKey: "quiet",
      by: "test",
    });
    const twice = await openCase(db(), {
      botId: A,
      kind: "channel_down",
      dedupeKey: "quiet",
      by: "test",
    });
    if (!opened.ok || !twice.ok) throw new Error("case");
    expect(twice.value.created).toBe(false);
    expect(twice.value.caseId).toBe(opened.value.caseId);
    expect(readFileSync("src/v4/seller/first-week.ts", "utf8")).not.toContain("friday");
    const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      crons?: { path: string }[];
    };
    expect((vercel.crons ?? []).some((c) => c.path === "/api/v4/cron/tick")).toBe(true);
  });
});
