import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimNotifications } from "./cases/cases";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import { orderCard } from "../channels/card";
import { notificationLine } from "../jobs/notify";
import { setTracking, trackingFromText, trackingMessage, trackingOf } from "./tracking";

/**
 * Трек-номер (044, опись 03.12, 17 золотых диалогов v3): продавец вводит номер,
 * покупателю уходит одно уведомление на его языке; тот же номер второй раз не
 * уходит, исправленный — уходит; отменённый заказ — отказ; чужой магазин заказа не видит.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a044";
const B = "bbbbbbbb-0000-4000-8000-00000000b044";
let pg: PGlite;

async function order(bot: string, ext: string) {
  const db = pgliteV4(pg, { botId: bot });
  const product = await saveProduct(db, {
    botId: bot,
    title: "Кашпо",
    kind: "file",
    priceMinor: 500_000,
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

describe("разбор трек-номера", () => {
  it("СДЭК, Казпочта, свой номер, ссылка; мусор — null", () => {
    expect(trackingFromText("12345 67890")?.carrier).toBe("cdek");
    expect(trackingFromText("rr123456789kz")).toEqual({
      number: "RR123456789KZ",
      carrier: "kazpost",
      url: "https://post.kz/",
    });
    expect(trackingFromText("AB-12345")).toEqual({ number: "AB-12345", url: null, carrier: null });
    expect(trackingFromText("https://dostavka.yandex.ru/t/1")?.url).toBe(
      "https://dostavka.yandex.ru/t/1",
    );
    expect(trackingFromText("http://x.ru/1")).toBeNull();
    expect(trackingFromText("отправила")).toBeNull();
  });

  it("сообщение покупателю на 4 языках", () => {
    const t = trackingFromText("1234567890")!;
    expect(trackingMessage("ru", 7, t)).toContain("Ваш заказ №7 отправлен");
    expect(trackingMessage("kk", 7, t)).toContain("Трек-нөмір: 1234567890 (СДЭК)");
    expect(trackingMessage("en", 7, t)).toContain("Track it: https://www.cdek.ru");
    expect(trackingMessage("uz", 7, t)).toContain("Trek-raqam");
  });
});

describe("трек-номер в базе", () => {
  it("номер записан, покупателю одно уведомление; тот же — already; исправленный — снова", async () => {
    const { db, orderId, no, buyerId } = await order(A, "t-1");
    const first = await setTracking(db, {
      botId: A,
      orderId,
      text: "RR123456789KZ",
      by: "seller:o",
    });
    expect(first).toMatchObject({ ok: true, value: { outcome: "sent" } });
    const again = await setTracking(db, {
      botId: A,
      orderId,
      text: " rr 123456789 kz ",
      by: "seller:o",
    });
    expect(again).toMatchObject({ ok: true, value: { outcome: "already" } });
    const fixed = await setTracking(db, {
      botId: A,
      orderId,
      text: "RR987654321KZ",
      by: "seller:o",
    });
    expect(fixed).toMatchObject({ ok: true, value: { outcome: "sent" } });

    const queued = (await claimNotifications(pgliteV4(pg), "now", 50)).filter(
      (n) => n.kind === "tracking" && n.orderId === orderId,
    );
    expect(queued).toHaveLength(2);
    expect(queued.every((n) => n.audience === "buyer" && n.params.buyer_id === buyerId)).toBe(true);
    expect(queued.map((n) => notificationLine(n, "ru"))).toEqual([
      `📦 Ваш заказ №${no} отправлен.\nТрек-номер: RR123456789KZ (Казпочта)\nОтследить: https://post.kz/ — введите номер на сайте.`,
      `📦 Ваш заказ №${no} отправлен.\nТрек-номер: RR987654321KZ (Казпочта)\nОтследить: https://post.kz/ — введите номер на сайте.`,
    ]);

    // Карточка заказа покупателя («где мой заказ») показывает последний номер.
    const last = trackingOf(
      (await db.call("order_tracking", { p_bot_id: A, p_order_id: orderId }))[0]?.order_tracking,
    );
    const card = orderCard({
      no,
      state: "unpaid",
      paidMinor: 0,
      dueMinor: 500_000,
      totalMinor: 500_000,
      currency: "KZT",
      lang: "kk",
      cancellable: false,
      cancelled: false,
      pay: null,
      ...(last ? { tracking: last } : {}),
    });
    expect(card.text).toContain("Трек-нөмір: RR987654321KZ (Казпочта)");

    const sheet = (await db.call("order_sheet", { p_bot_id: A, p_order_id: orderId }))[0]
      ?.order_sheet as { tracking: { number: string } };
    expect(sheet.tracking.number).toBe("RR987654321KZ");
  });

  it("два продавца жмут одновременно — одно уведомление", async () => {
    const { db, orderId } = await order(A, "t-race");
    const both = await Promise.all([
      setTracking(db, { botId: A, orderId, text: "AB-777777", by: "seller:a" }),
      setTracking(db, { botId: A, orderId, text: "AB-777777", by: "seller:b" }),
    ]);
    expect(both.map((r) => r.ok && r.value.outcome).sort()).toEqual(["already", "sent"]);
    const rows = await pg.query("select count(*)::int as n from v4.shipments where order_id = $1", [
      orderId,
    ]);
    expect(rows.rows[0]).toEqual({ n: 1 });
  });

  it("неверный текст и отменённый заказ — отказ, ничего не записано", async () => {
    const { db, orderId } = await order(A, "t-cancel");
    expect(await setTracking(db, { botId: A, orderId, text: "скоро", by: "seller:o" })).toEqual({
      ok: false,
      code: "bad_status",
    });
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 'buyer', closed_at = now() where id = $1",
      [orderId],
    );
    expect(await setTracking(db, { botId: A, orderId, text: "AB-123456", by: "seller:o" })).toEqual(
      {
        ok: false,
        code: "bad_status",
      },
    );
    const rows = await pg.query("select count(*)::int as n from v4.shipments where order_id = $1", [
      orderId,
    ]);
    expect(rows.rows[0]).toEqual({ n: 0 });
  });

  it("чужой магазин заказ не видит", async () => {
    const { orderId } = await order(A, "t-foreign");
    const asB = pgliteV4(pg, { botId: B });
    expect(await setTracking(asB, { botId: B, orderId, text: "AB-123456", by: "x" })).toEqual({
      ok: false,
      code: "order_not_found",
    });
  });
});
