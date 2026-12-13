import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPromo } from "@/v4/core/promo";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { todayInTz } from "@/core/fulfillment/pure";
import { cartProductIds, placeOnV4, type V4WebHandover } from "./web-place";

describe("корзина сайта → заказ v4", () => {
  it("вариант товара не теряется: в заказ идёт id варианта, количество — повтором", () => {
    expect(
      cartProductIds([
        { product_id: "p1", product_variant_id: "v1", quantity: 2 },
        { product_id: "p2", product_variant_id: null, quantity: 1 },
        { product_id: "", quantity: 1 },
      ]),
    ).toEqual(["v1", "v1", "p2"]);
  });
});

/**
 * Промокод и подарок с сайта для магазина v4 (разбор 06.12, дыра 16): раньше
 * они молча терялись. Настоящий Postgres, роль магазина.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000000ee";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
let product: string;
let n = 0;
const order = (opts: Parameters<typeof placeOnV4>[5]) =>
  placeOnV4(db(), A, `web_${++n}`, [{ product_id: product, quantity: 1 }], "KZ", {
    claimId: `c${n}`,
    ...opts,
  });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  product = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Гайд', 'file', 1000000) returning id",
      [A],
    )
  ).rows[0]!.id;
  const p = await createPromo(db(), {
    botId: A,
    code: "SALE10",
    kind: "percent",
    value: 10,
    currency: null,
    maxUses: null,
    oncePerBuyer: false,
    expiresAt: null,
    by: "seller",
  });
  if (!p.ok) throw new Error(p.reason);
}, 60_000);

afterAll(async () => {
  await pg.close();
});

describe("сайт → v4: промокод и подарок", () => {
  it("верный промокод уходит в заказ со скидкой", async () => {
    const r = await order({ promoCode: " sale10 " });
    expect(r.ok && "via" in r).toBe(true);
    if (!r.ok || !("via" in r)) return;
    const money = await pg.query<{ total_minor: string }>(
      "select total_minor from v4.orders where id = $1",
      [r.orderId],
    );
    expect(Number(money.rows[0]!.total_minor)).toBe(900000);
  });

  it("неверный промокод — отказ, заказ отменён, а не оплачивается без скидки", async () => {
    const before = Number(
      (await pg.query<{ c: string }>("select count(*) c from v4.orders where status = 'open'"))
        .rows[0]!.c,
    );
    expect(await order({ promoCode: "NOPE99" })).toEqual({ ok: false, reason: "promo_invalid" });
    const open = Number(
      (await pg.query<{ c: string }>("select count(*) c from v4.orders where status = 'open'"))
        .rows[0]!.c,
    );
    expect(open).toBe(before);
    const closed = await pg.query<{ close_reason: string }>(
      "select close_reason from v4.orders where status = 'cancelled' order by created_at desc limit 1",
    );
    expect(closed.rows[0]!.close_reason).toBe("promo:not_found");
  });

  it("«это подарок» и упаковка — честный отказ до заказа", async () => {
    const count = async () =>
      Number((await pg.query<{ c: string }>("select count(*) c from v4.orders")).rows[0]!.c);
    const before = await count();
    for (const opts of [
      { gift: { recipient: "Аня", message: "С днём рождения" } },
      { giftWrap: true },
    ]) {
      expect(await order(opts)).toEqual({ ok: false, reason: "gift_unavailable" });
    }
    expect(await count()).toBe(before);
  });

  it("код сертификата с сайта уменьшает заказ; неверный — отказ и отмена (19.5)", async () => {
    await db().call("issue_gift", {
      p_bot_id: A,
      p_code: "GIFT-3000",
      p_face_minor: 300000,
      p_currency: "KZT",
      p_buyer_id: null,
    });
    const ok = await order({ giftCode: "gift-3000" });
    expect(ok.ok).toBe(true);
    if (!ok.ok || !("orderId" in ok)) return;
    const row = await pg.query<{ total: string; gift: string }>(
      "select total_minor::text total, gift_discount_minor::text gift from v4.orders where id = $1",
      [ok.orderId],
    );
    expect(row.rows[0]).toEqual({ total: "700000", gift: "300000" });
    const bad = await order({ giftCode: "NOPE-1" });
    expect(bad).toEqual({ ok: false, reason: "gift_invalid" });
    const closed = await pg.query<{ close_reason: string }>(
      "select close_reason from v4.orders where status = 'cancelled' order by created_at desc, id desc limit 1",
    );
    expect(closed.rows[0]!.close_reason).toBe("gift:invalid");
  });

  it("закончившийся товар без предзаказа — «нет в наличии», заказа нет (106)", async () => {
    const box = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, track_stock) values ($1, 'Коробка', 'file', 1000, true) returning id",
        [A],
      )
    ).rows[0]!.id;
    const r = await placeOnV4(db(), A, "web_box", [{ product_id: box, quantity: 1 }], "KZ", {
      claimId: "box1",
    });
    expect(r).toEqual({ ok: false, reason: "out_of_stock" });
  });
});

/**
 * Вещь с сайта для магазина v4: способ получения, дата, адрес, зона и телефон
 * раньше терялись — продавец получал заказ без адреса, без платы за зону.
 */
describe("сайт → v4: выдача вещи", () => {
  let cake: string;
  // Сегодня в поясе магазина (база берёт Asia/Almaty, когда пояс не задан).
  const today = todayInTz("Asia/Almaty");
  const plus = (d: number) =>
    new Date(Date.parse(`${today}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  const handover = (over: Partial<V4WebHandover> = {}): V4WebHandover => ({
    physical: true,
    facts: {
      pickup: true,
      delivery: true,
      zones: [
        { id: "center", name: "Центр", price: 1500 },
        { id: "far", name: "Пригород", price: 3000 },
      ],
      zoneCurrency: "KZT",
      freeFrom: { currency: "KZT", general: 0, zones: { far: 3000 } },
      dates: [today],
      today,
    },
    rules: { weekdays: [], ranges: [{ from: plus(10), to: plus(10) }] },
    slots: [],
    ...over,
  });
  const buy = (opts: Parameters<typeof placeOnV4>[5], h = handover(), id = cake) =>
    placeOnV4(
      db(),
      A,
      `web_${++n}`,
      [{ product_id: id, quantity: 1 }],
      "KZ",
      {
        claimId: `c${n}`,
        ...opts,
      },
      h,
    );
  const row = (id: string) =>
    pg
      .query<Record<string, string | null>>(
        `select fulfill_on::text on_, fulfill_zone zone, fulfill_address address, fulfill_phone phone,
                delivery_minor::text delivery, total_minor::text total, flower->>'note' note, status
           from v4.orders where id = $1`,
        [id],
      )
      .then((r) => r.rows[0]!);
  const count = async () =>
    Number((await pg.query<{ c: string }>("select count(*) c from v4.orders")).rows[0]!.c);

  beforeAll(async () => {
    cake = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, 'Торт', 'file', 400000, true) returning id",
        [A],
      )
    ).rows[0]!.id;
  });

  it("доставка в зону: дата, адрес, телефон и плата за зону в заказе", async () => {
    const r = await buy({
      fulfillment: {
        type: "delivery",
        date: plus(2),
        zoneId: "center",
        address: " Абая 1 ",
        note: "домофон 12",
      },
      contact: { name: "Аня", phone: "+77010000000" },
    });
    expect(r.ok).toBe(true);
    if (!r.ok || !("orderId" in r)) return;
    expect(await row(r.orderId)).toMatchObject({
      on_: plus(2),
      zone: "center",
      address: "Абая 1",
      phone: "+77010000000",
      delivery: "150000",
      total: "550000",
      note: "домофон 12",
    });
  });

  it("порог бесплатной доставки зоны: сумма товаров выше — доставка 0", async () => {
    const r = await buy({
      fulfillment: { type: "delivery", date: plus(1), zoneId: "far", address: "Дачи" },
    });
    if (!r.ok || !("orderId" in r)) throw new Error("заказ не создан");
    expect(await row(r.orderId)).toMatchObject({ zone: "far", delivery: "0", total: "400000" });
  });

  it("самовывоз: дата без адреса и без платы", async () => {
    const r = await buy({ fulfillment: { type: "pickup", date: today, address: "лишнее" } });
    if (!r.ok || !("orderId" in r)) throw new Error("заказ не создан");
    expect(await row(r.orderId)).toMatchObject({ on_: today, address: null, delivery: "0" });
  });

  it("неверная форма — отказ до заказа: заказов не прибавилось", async () => {
    const before = await count();
    expect(await buy({})).toEqual({ ok: false, reason: "missing" });
    expect(
      await buy({ fulfillment: { type: "delivery", date: plus(1), zoneId: "moon", address: "x" } }),
    ).toEqual({ ok: false, reason: "zone" });
    expect(
      await buy({ fulfillment: { type: "delivery", date: plus(1), zoneId: "center" } }),
    ).toEqual({ ok: false, reason: "address" });
    expect(await buy({ fulfillment: { type: "pickup", date: plus(-1) } })).toEqual({
      ok: false,
      reason: "date_early",
      minDate: today,
    });
    expect(await buy({ fulfillment: { type: "pickup", date: plus(10) } })).toEqual({
      ok: false,
      reason: "date_closed",
      nextDate: plus(11),
    });
    expect(
      await buy(
        { fulfillment: { type: "pickup", date: plus(1) } },
        handover({ facts: { ...handover().facts, pickup: false } }),
      ),
    ).toEqual({ ok: false, reason: "type" });
    expect(
      await buy(
        { fulfillment: { type: "pickup", date: plus(1), slot: "9:00" } },
        handover({ slots: ["10:00–12:00"] }),
      ),
    ).toEqual({ ok: false, reason: "slot" });
    expect(await count()).toBe(before);
  });

  it("срок изготовления длиннее даты — заказ отменён, покупатель видит отказ", async () => {
    await pg.query("update v4.products set lead_days = 3 where id = $1", [cake]);
    try {
      expect(await buy({ fulfillment: { type: "pickup", date: plus(1) } })).toEqual({
        ok: false,
        reason: "date",
      });
      const last = await pg.query<{ status: string; close_reason: string }>(
        "select status, close_reason from v4.orders order by created_at desc, id desc limit 1",
      );
      expect(last.rows[0]).toEqual({ status: "cancelled", close_reason: "fulfillment:early" });
    } finally {
      await pg.query("update v4.products set lead_days = 0 where id = $1", [cake]);
    }
  });

  it("цифровое без выдачи: форма доставки не нужна", async () => {
    const r = await buy({}, null as unknown as V4WebHandover, product);
    expect(r.ok).toBe(true);
  });
});
