import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPromo } from "@/v4/core/promo";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { cartProductIds, placeOnV4 } from "./web-place";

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
