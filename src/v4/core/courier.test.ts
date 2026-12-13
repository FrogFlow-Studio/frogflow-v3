import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimNotifications } from "./cases/cases";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import { orderCard } from "../channels/card";
import { notificationLine } from "../jobs/notify";
import { orderSheetText } from "../screens/seller-day";
import { courierKey, setCourier, setTracking, trackingMessage, trackingOf } from "./tracking";

/**
 * Курьер по заказу (130, модуль courier, перенос v3 core/fulfillment/courier):
 * продавец передаёт заказ курьеру — служба, ссылка https, телефон; покупателю
 * одно сообщение на его языке, то же самое второй раз не уходит, смена курьера —
 * уходит; «где мой заказ» и лист заказа продавца показывают последнего курьера.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a130";
const B = "bbbbbbbb-0000-4000-8000-00000000b130";
let pg: PGlite;

async function order(bot: string, ext: string) {
  const db = pgliteV4(pg, { botId: bot });
  const product = await saveProduct(db, {
    botId: bot,
    title: "Букет",
    kind: "file",
    priceMinor: 900_000,
  });
  if (!product.ok) throw new Error(product.code);
  const buyerId = await touchBuyer(db, {
    botId: bot,
    channel: "telegram",
    externalId: ext,
    country: "KZ",
  });
  const o = await placeOrder(db, {
    botId: bot,
    buyerId,
    country: "KZ",
    productIds: [product.value],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  return { db, orderId: o.value.id, no: o.value.no, buyerId };
}

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("сообщение о курьере", () => {
  it("4 языка: служба, ссылка, телефон", () => {
    const t = {
      number: null,
      url: "https://go.yandex/t/1",
      carrier: null,
      courier: { provider: "yandex", phone: "+7 701 111 22 33" },
    } as const;
    expect(trackingMessage("ru", 5, t)).toBe(
      "🚚 Заказ №5 передан курьеру (Яндекс Доставка).\nОтследить: https://go.yandex/t/1\nТелефон курьера: +7 701 111 22 33",
    );
    expect(trackingMessage("kk", 5, t)).toContain("курьерге берілді (Яндекс Жеткізу)");
    expect(trackingMessage("en", 5, t)).toContain("Courier's phone: +7 701 111 22 33");
    expect(trackingMessage("uz", 5, t)).toContain("kuryerga topshirildi");
  });

  it("ключ «один раз»: тот же телефон в другой записи — тот же ключ, не длиннее 80", () => {
    const a = courierKey({ provider: "own", url: null, phone: "+7 (701) 111-22-33" });
    expect(a).toBe(courierKey({ provider: "own", url: null, phone: "+77011112233" }));
    expect(
      courierKey({ provider: "own", url: `https://x.kz/${"a".repeat(300)}`, phone: null }).length,
    ).toBeLessThanOrEqual(80);
    expect(courierKey({ provider: "own", url: "https://x.kz/1", phone: null })).not.toBe(
      courierKey({ provider: "own", url: "https://x.kz/2", phone: null }),
    );
  });
});

describe("курьер в базе", () => {
  it("передан — покупателю одно сообщение; повтор — already; смена курьера — снова; видно в карточке и листе", async () => {
    const { db, orderId, no, buyerId } = await order(A, "c-1");
    const input = {
      botId: A,
      orderId,
      provider: "indrive" as const,
      phone: "+7 701 000 00 01",
      by: "seller:o",
    };
    expect(await setCourier(db, input)).toMatchObject({ ok: true, value: { outcome: "sent" } });
    expect(await setCourier(db, input)).toMatchObject({ ok: true, value: { outcome: "already" } });
    expect(
      await setCourier(db, {
        ...input,
        provider: "own",
        phone: "+7 701 000 00 02",
        url: "https://t.kz/9",
      }),
    ).toMatchObject({ ok: true, value: { outcome: "sent" } });

    const queued = (await claimNotifications(pgliteV4(pg), "now", 50)).filter(
      (n) => n.kind === "tracking" && n.orderId === orderId,
    );
    expect(queued.every((n) => n.audience === "buyer" && n.params.buyer_id === buyerId)).toBe(true);
    expect(queued.map((n) => notificationLine(n, "ru"))).toEqual([
      `🚚 Заказ №${no} передан курьеру (inDrive).\nТелефон курьера: +7 701 000 00 01`,
      `🚚 Заказ №${no} передан курьеру (курьер магазина).\nОтследить: https://t.kz/9\nТелефон курьера: +7 701 000 00 02`,
    ]);

    const last = trackingOf(
      (await db.call("order_tracking", { p_bot_id: A, p_order_id: orderId }))[0]?.order_tracking,
    );
    expect(last?.courier).toEqual({ provider: "own", phone: "+7 701 000 00 02" });
    const card = orderCard({
      no,
      state: "unpaid",
      paidMinor: 0,
      dueMinor: 900_000,
      totalMinor: 900_000,
      currency: "KZT",
      lang: "ru",
      cancellable: false,
      cancelled: false,
      ...(last ? { tracking: last } : {}),
    });
    expect(card.text).toContain("Курьер: курьер магазина");
    expect(card.text).toContain("Телефон курьера: +7 701 000 00 02");

    const sheet = (await db.call("order_sheet", { p_bot_id: A, p_order_id: orderId }))[0]
      ?.order_sheet as {
      tracking: unknown;
    };
    const text = orderSheetText({
      money: "№1",
      receipt: null,
      step: null,
      events: [],
      tracking: trackingOf(sheet.tracking),
      lang: "ru",
    });
    expect(text).toContain("🚚 курьер магазина · +7 701 000 00 02 · https://t.kz/9");

    // Трек-номер после курьера — снова обычная отправка, курьер в карточке уходит.
    await setTracking(db, { botId: A, orderId, text: "AB-123456", by: "seller:o" });
    const after = trackingOf(
      (await db.call("order_tracking", { p_bot_id: A, p_order_id: orderId }))[0]?.order_tracking,
    );
    expect(after).toEqual({ number: "AB-123456", url: null, carrier: null });
  });

  it("два продавца жмут одновременно — одно сообщение", async () => {
    const { db, orderId } = await order(A, "c-race");
    const one = { botId: A, orderId, provider: "yandex" as const, by: "seller:a" };
    const both = await Promise.all([
      setCourier(db, one),
      setCourier(db, { ...one, by: "seller:b" }),
    ]);
    expect(both.map((r) => r.ok && r.value.outcome).sort()).toEqual(["already", "sent"]);
    const rows = await pg.query("select count(*)::int as n from v4.shipments where order_id = $1", [
      orderId,
    ]);
    expect(rows.rows[0]).toEqual({ n: 1 });
  });

  it("http-ссылка, плохой телефон, отменённый заказ — отказ, ничего не записано", async () => {
    const { db, orderId } = await order(A, "c-bad");
    const base = { botId: A, orderId, provider: "other" as const, by: "seller:o" };
    expect(await setCourier(db, { ...base, url: "http://x.kz/1" })).toEqual({
      ok: false,
      code: "bad_status",
    });
    expect(await setCourier(db, { ...base, phone: "звоните" })).toEqual({
      ok: false,
      code: "bad_status",
    });
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 'buyer', closed_at = now() where id = $1",
      [orderId],
    );
    expect(await setCourier(db, base)).toEqual({ ok: false, code: "bad_status" });
    const rows = await pg.query("select count(*)::int as n from v4.shipments where order_id = $1", [
      orderId,
    ]);
    expect(rows.rows[0]).toEqual({ n: 0 });
  });

  it("чужой магазин заказ не видит", async () => {
    const { orderId } = await order(A, "c-foreign");
    const asB = pgliteV4(pg, { botId: B });
    expect(await setCourier(asB, { botId: B, orderId, provider: "own", by: "x" })).toEqual({
      ok: false,
      code: "order_not_found",
    });
  });
});
