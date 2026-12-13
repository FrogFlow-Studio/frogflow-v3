import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import { listReviews, productRating, reviewAskDays, setReviewAskDays } from "./reviews";
import { notificationButtons, notificationLine } from "../jobs/notify";
import type { QueuedNotification } from "./cases/cases";
import type { CheckoutShop } from "../channels/checkout-card";
import { runShopHook } from "../channels/shop-hook";

/**
 * Оценки (124, этап 9.4), как в v3: через N дней после выдачи — одна просьба оценить
 * (не раньше, не ночью, не по тестовому и не по уже оценённому); кнопка 1–5 пишет
 * оценку только по выданному заказу; карточка товара показывает среднюю; перенос
 * оценки v3 не перезаписывает новую.
 */
const A = "abababab-0000-4000-8000-00000000a124";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: [],
  minDate: "2026-12-10",
};
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);
let product = "";
let other = "";
const DAY = 86_400_000;
// 12:00 по Алматы (UTC+5).
const NOON = new Date("2026-12-20T07:00:00Z");

async function fulfilledOrder(chatId: string, at: Date | null, productId = product) {
  const buyerId = await touchBuyer(db(), {
    botId: A,
    channel: "telegram",
    externalId: chatId,
    country: "KZ",
  });
  const o = await placeOrder(db(), {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [productId],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  if (at) {
    await pg.query("update v4.orders set status = 'fulfilled' where id = $1", [o.value.id]);
    await pg.query(
      "insert into v4.order_events (bot_id, order_id, kind, created_by, created_at) values ($1, $2, 'fulfilled', 'test', $3)",
      [A, o.value.id, at.toISOString()],
    );
  }
  return { buyerId, orderId: o.value.id };
}

async function queue(now: Date) {
  const r = await svc().call("queue_review_asks", { p_bot_id: A, p_now: now.toISOString() });
  return Number(r[0]?.queue_review_asks);
}

async function asks(buyerId: string) {
  const r = await pg.query<{ n: number }>(
    "select count(*)::int n from v4.notifications where bot_id = $1 and kind = 'review_ask' and params->>'buyer_id' = $2",
    [A, buyerId],
  );
  return r.rows[0]!.n;
}

function chat(chatId: string) {
  const calls: { text: string; buttons: { label: string; data: string }[] }[] = [];
  const send = async (m: { text: string; buttons: { label: string; data: string }[] }) => {
    calls.push({ text: m.text, buttons: m.buttons });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  let n = 0;
  const tap = (data: string) =>
    runShopHook(db(), {
      botId: A,
      shop,
      send,
      event: {
        eventId: `${chatId}-${++n}`,
        channel: "telegram",
        chatId,
        windowOpen: true,
        tap: { kind: "button", data },
      },
    });
  return { tap, last: () => calls.at(-1)! };
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  for (const t of ["Свеча", "Плед"]) {
    const p = await saveProduct(db(), { botId: A, title: t, kind: "file", priceMinor: 100_000 });
    if (!p.ok) throw new Error(p.code);
    if (!product) product = p.value;
    else other = p.value;
  }
}, 60_000);
afterAll(async () => pg.close());

describe("срок просьбы", () => {
  it("1–30 дней, по умолчанию 3", async () => {
    expect(await reviewAskDays(db(), A)).toBe(3);
    expect(await setReviewAskDays(db(), { botId: A, days: 0 })).toEqual({
      ok: false,
      code: "bad_days",
    });
    expect(await setReviewAskDays(db(), { botId: A, days: 5 })).toEqual({ ok: true, days: 5 });
    expect(await reviewAskDays(db(), A)).toBe(5);
  });
});

describe("просьба оценить", () => {
  it("через N дней после выдачи — одна; раньше, позже края, ночью и без выдачи — нет", async () => {
    const due = await fulfilledOrder("rv-due", new Date(NOON.getTime() - 6 * DAY));
    const early = await fulfilledOrder("rv-early", new Date(NOON.getTime() - 2 * DAY));
    const late = await fulfilledOrder("rv-late", new Date(NOON.getTime() - 10 * DAY));
    const open = await fulfilledOrder("rv-open", null);
    expect(await queue(new Date("2026-12-20T18:00:00Z"))).toBe(0); // 23:00 в Алматы
    await queue(NOON);
    await queue(NOON);
    expect(await asks(due.buyerId)).toBe(1);
    expect(await asks(early.buyerId)).toBe(0);
    expect(await asks(late.buyerId)).toBe(0);
    expect(await asks(open.buyerId)).toBe(0);

    const q = {
      audience: "buyer",
      kind: "review_ask",
      orderId: due.orderId,
      params: { product_id: product, title: "Свеча" },
    } as unknown as QueuedNotification;
    expect(notificationLine(q, "ru")).toContain("Как вам «Свеча»?");
    expect(notificationButtons(q, "en").map((b) => b.data)).toEqual(
      [1, 2, 3, 4, 5].map((r) => `rate:${product}:${r}`),
    );
  });

  it("кнопка пишет оценку по выданному заказу; карточка показывает среднюю; чужой товар — нельзя", async () => {
    await fulfilledOrder("rv-chat", new Date(NOON.getTime() - 6 * DAY));
    const c = chat("rv-chat");
    await c.tap(`rate:${product}:4`);
    expect(c.last().text).toContain("Спасибо за оценку!");
    await c.tap(`rate:${other}:5`);
    expect(c.last().text).toContain("Оценить можно товар, который вы уже получили.");
    expect(await productRating(db(), A, product)).toEqual({ avg: 4, count: 1 });
    expect(await productRating(db(), A, other)).toBeNull();
    await c.tap(`open:${product}`);
    expect(c.last().text).toContain("★ Оценка 4,0 из 5 (1)");
    // Повтор обновляет, а не двоит.
    await c.tap(`rate:${product}:5`);
    expect(await productRating(db(), A, product)).toEqual({ avg: 5, count: 1 });
  });

  it("оценённый товар больше не просим; тестовый заказ — тоже", async () => {
    const x = await fulfilledOrder("rv-chat", new Date(NOON.getTime() - 6 * DAY));
    const t = await fulfilledOrder("rv-test", new Date(NOON.getTime() - 6 * DAY));
    await pg.query("update v4.orders set is_test = true where id = $1", [t.orderId]);
    await queue(NOON);
    expect(await asks(x.buyerId)).toBe(0);
    expect(await asks(t.buyerId)).toBe(0);
  });
});

describe("перенос и список", () => {
  it("оценка v3 по Telegram id; уже есть новая — не трогает; список для панели", async () => {
    const carry = (tg: number, rating: number) =>
      db().call("carry_review", {
        p_bot_id: A,
        p_telegram_id: tg,
        p_product_id: other,
        p_rating: rating,
        p_comment: " Отлично ",
        p_created_at: "2026-11-01T00:00:00Z",
      });
    await touchBuyer(db(), { botId: A, channel: "telegram", externalId: "777", country: "KZ" });
    expect((await carry(777, 3))[0]?.carry_review).toBe(true);
    expect((await carry(777, 1))[0]?.carry_review).toBe(false);
    expect((await carry(888, 5))[0]?.carry_review).toBe(false);
    const list = await listReviews(db(), A);
    const moved = list.rows.find((r) => r.source === "migration");
    expect(moved).toMatchObject({ productTitle: "Плед", rating: 3, comment: "Отлично" });
    expect(list.more).toBe(false);
  });
});
