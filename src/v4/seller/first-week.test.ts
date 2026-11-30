import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOrder, recordPayment } from "../core/money/money";
import { saveProduct } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { FIRST_STEP_TEXT, FIRST_STEPS, firstWeek } from "./first-week";

/**
 * Мастер «первые 7 дней» (071): новый магазин — все шаги открыты, следующий —
 * анкета; шаги закрываются делом (товар, способ оплаты, разговор, заказ, оплата);
 * после первой оплаты карточка видна ещё 7 дней; чужой магазин своё не видит.
 */
const A = "a9a9a9a9-0000-4000-8000-000000007101";
const B = "b9b9b9b9-0000-4000-8000-000000007102";
const D = 86_400_000;
let pg: PGlite;
const asA = () => pgliteV4(pg, { botId: A });
const done = async (now?: Date) =>
  (await firstWeek(asA(), A, now))!.steps.filter((s) => s.done).map((s) => s.key);

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => pg?.close());

describe("первые 7 дней", () => {
  it("подсказки на 4 языках у каждого шага", () => {
    for (const k of FIRST_STEPS)
      for (const l of ["ru", "kk", "en", "uz"] as const) {
        expect(FIRST_STEP_TEXT[k].title[l]).not.toBe("");
        expect(FIRST_STEP_TEXT[k].hint[l]).not.toBe("");
      }
  });

  it("путь до первой продажи: шаги закрываются делом", async () => {
    const w0 = (await firstWeek(asA(), A))!;
    expect(w0).toMatchObject({ day: 1, next: "profile", firstPaidAt: null, show: true });
    expect(await done()).toEqual([]);

    await pg.query("update v4.shops set seller_profile = $2 where bot_id = $1", [
      A,
      JSON.stringify({
        about: "Вазы ручной работы",
        payment_terms: "Перевод на Kaspi",
        delivery_terms: "Казпочта, 3–5 дней",
      }),
    ]);
    expect(await done()).toEqual(["profile"]);

    const p = await saveProduct(asA(), {
      botId: A,
      title: "Ваза",
      kind: "file",
      priceMinor: 500000,
    });
    if (!p.ok) throw new Error(p.code);
    await pg.query(
      "insert into v4.payment_methods (bot_id, kind, country, currency, details) values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi 4400…')",
      [A],
    );
    expect(await done()).toEqual(["profile", "product", "payment"]);
    expect((await firstWeek(asA(), A))!.next).toBe("chat");

    const buyer = (
      await pg.query<{ id: string }>(
        "insert into v4.buyers (bot_id, country) values ($1, 'KZ') returning id",
        [A],
      )
    ).rows[0]!.id;
    await pg.query(
      "insert into v4.messages (bot_id, buyer_id, channel, direction, author, text) values ($1, $2, 'telegram', 'in', 'buyer', 'Здравствуйте')",
      [A, buyer],
    );
    const o = await createOrder(asA(), {
      botId: A,
      buyerId: buyer,
      country: "KZ",
      productIds: [p.value],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    expect(await done()).toEqual(["profile", "product", "payment", "chat", "order"]);

    const paid = await recordPayment(asA(), {
      botId: A,
      orderId: o.value.id,
      amountMinor: o.value.totalMinor,
      currency: "KZT",
      method: "transfer",
      externalRef: "first-week",
      by: "seller",
    });
    if (!paid.ok) throw new Error(paid.code);
    const w = (await firstWeek(asA(), A))!;
    expect(w.next).toBeNull();
    expect(w.show).toBe(true);
    expect(w.firstPaidAt).not.toBeNull();
    // Через 8 дней после первой оплаты карточка уходит.
    const later = new Date(Date.parse(w.firstPaidAt!) + 8 * D);
    expect((await firstWeek(asA(), A, later))!).toMatchObject({ show: false, day: 9 });
  });

  it("чужой магазин видит только своё", async () => {
    const b = (await firstWeek(pgliteV4(pg, { botId: B }), B))!;
    expect(b.steps.every((s) => !s.done)).toBe(true);
    expect(await firstWeek(asA(), "c9c9c9c9-0000-4000-8000-000000007103")).toBeNull();
  });
});
