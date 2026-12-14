import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { createOrder, recordPayment } from "./money/money";
import { issueCabinetLink } from "./access/access";
import { openCabinet } from "../cabinet/cabinet";
import { allLangsOffer, orderAllLangs, setAllLangs, setAllLangsOffer } from "./all-langs";

/**
 * «Все языки» за ×N (165), как v3 multi_language «до оформления»: у живых магазинов
 * 14.12 так куплено 14 заказов. Цифровой товар с файлами на N языках стоит ×N,
 * в кабинете — файлы на всех языках.
 */

const A = "aaaaaaaa-0000-4000-8000-0000000000e1";
const B = "bbbbbbbb-0000-4000-8000-0000000000e2";
let pg: PGlite;
const asA = () => pgliteV4(pg, { botId: A });

let book: string; // ru и kk
let ruOnly: string; // один язык

async function product(fields: Record<string, unknown>): Promise<string> {
  const cols = Object.keys(fields);
  const r = await pg.query<{ id: string }>(
    `insert into v4.products (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    cols.map((c) => fields[c]),
  );
  return r.rows[0]!.id;
}
async function file(productId: string, language: string | null, name: string) {
  await pg.query(
    "insert into v4.product_files (bot_id, product_id, language, storage_path, file_name) values ($1, $2, $3, $4, $5)",
    [A, productId, language, `${A}/${name}`, name],
  );
}
async function buyer() {
  return (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', 'ru') returning id",
      [A],
    )
  ).rows[0]!.id;
}
async function order(b: string, productIds: string[]) {
  const o = await createOrder(asA(), {
    botId: A,
    buyerId: b,
    country: "KZ",
    productIds,
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  return o.value;
}
const money = async (orderId: string) =>
  (
    await pg.query<{ subtotal: string; total: string; all_langs: boolean }>(
      "select subtotal_minor::text subtotal, total_minor::text total, all_langs from v4.orders where id = $1",
      [orderId],
    )
  ).rows[0]!;
const events = async (orderId: string) =>
  (
    await pg.query<{ detail: Record<string, unknown> }>(
      "select detail from v4.order_events where order_id = $1 and kind = 'all_langs' order by id",
      [orderId],
    )
  ).rows.map((r) => r.detail);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
  book = await product({ bot_id: A, title: "Тетрадь", kind: "file", base_price_minor: 150_000 });
  await file(book, "ru", "Тетрадь.pdf");
  await file(book, "kk", "Дәптер.pdf");
  await file(book, null, "Ответы.pdf");
  ruOnly = await product({ bot_id: A, title: "Плакат", kind: "file", base_price_minor: 50_000 });
  await file(ruOnly, "ru", "Плакат.pdf");
}, 60_000);
afterAll(async () => pg.close());

describe("настройка магазина", () => {
  it("по умолчанию не предлагается; продавец включает", async () => {
    expect(await allLangsOffer(asA(), A)).toBe(false);
    expect(await setAllLangsOffer(asA(), { botId: A, on: true })).toBe(true);
    expect(await allLangsOffer(asA(), A)).toBe(true);
  });

  it("чужой магазин не меняется", async () => {
    await expect(setAllLangsOffer(asA(), { botId: B, on: true })).rejects.toBeTruthy();
    expect(await allLangsOffer(pgliteV4(pg), B)).toBe(false);
  });
});

describe("заказ «Все языки»", () => {
  it("×N только у цифрового товара на нескольких языках, событие с суммой, выключение возвращает цену", async () => {
    const b = await buyer();
    const o = await order(b, [book, ruOnly]);
    expect(await money(o.id)).toEqual({ subtotal: "200000", total: "200000", all_langs: false });
    expect(await orderAllLangs(asA(), A, o.id)).toEqual({
      on: false,
      langs: ["kk", "ru"],
      extraMinor: 150_000,
      currency: "KZT",
      can: true,
    });
    expect(await setAllLangs(asA(), { botId: A, orderId: o.id, on: true, by: "bot" })).toEqual({
      ok: true,
    });
    expect(await money(o.id)).toEqual({ subtotal: "350000", total: "350000", all_langs: true });
    // повтор того же выбора — без второго события
    await setAllLangs(asA(), { botId: A, orderId: o.id, on: true, by: "bot" });
    expect(await events(o.id)).toEqual([
      { on: true, amount_minor: 150_000, currency: "KZT", total_minor: 350_000 },
    ]);
    expect((await orderAllLangs(asA(), A, o.id))?.on).toBe(true);
    await setAllLangs(asA(), { botId: A, orderId: o.id, on: false, by: "bot" });
    expect(await money(o.id)).toEqual({ subtotal: "200000", total: "200000", all_langs: false });
    expect((await events(o.id))[1]).toEqual({
      on: false,
      amount_minor: -150_000,
      currency: "KZT",
      total_minor: 200_000,
    });
  });

  it("нет товара на нескольких языках — nothing, кнопки нет", async () => {
    const o = await order(await buyer(), [ruOnly]);
    expect((await orderAllLangs(asA(), A, o.id))?.can).toBe(false);
    expect(await setAllLangs(asA(), { botId: A, orderId: o.id, on: true, by: "bot" })).toEqual({
      ok: false,
      code: "nothing",
    });
    expect(await events(o.id)).toEqual([]);
  });

  it("оплаченный и со скидкой не меняется", async () => {
    const paid = await order(await buyer(), [book]);
    await recordPayment(asA(), {
      botId: A,
      orderId: paid.id,
      amountMinor: 1000,
      currency: "KZT",
      method: "transfer",
      externalRef: "al-part",
      by: "t",
    });
    expect((await orderAllLangs(asA(), A, paid.id))?.can).toBe(false);
    expect(await setAllLangs(asA(), { botId: A, orderId: paid.id, on: true, by: "bot" })).toEqual({
      ok: false,
      code: "paid",
    });
    const promo = await order(await buyer(), [book]);
    await pg.query(
      "update v4.orders set promo_discount_minor = 1000, total_minor = total_minor - 1000 where id = $1",
      [promo.id],
    );
    expect(await setAllLangs(asA(), { botId: A, orderId: promo.id, on: true, by: "bot" })).toEqual({
      ok: false,
      code: "discounted",
    });
    expect((await money(promo.id)).subtotal).toBe("150000");
  });

  it("магазин не предлагает — off", async () => {
    await setAllLangsOffer(asA(), { botId: A, on: false });
    const o = await order(await buyer(), [book]);
    expect((await orderAllLangs(asA(), A, o.id))?.can).toBe(false);
    expect(await setAllLangs(asA(), { botId: A, orderId: o.id, on: true, by: "bot" })).toEqual({
      ok: false,
      code: "off",
    });
    await setAllLangsOffer(asA(), { botId: A, on: true });
  });
});

describe("кабинет", () => {
  const filesOf = async (b: string) => {
    const link = await issueCabinetLink(asA(), A, b);
    const c = await openCabinet(pgliteV4(pg), A, link.token);
    return (c?.entries ?? []).flatMap((e) => e.files.map((f) => f.name)).sort();
  };
  const pay = async (orderId: string, ref: string) => {
    const m = await money(orderId);
    const p = await recordPayment(asA(), {
      botId: A,
      orderId,
      amountMinor: Number(m.total),
      currency: "KZT",
      method: "transfer",
      externalRef: ref,
      by: "t",
    });
    if (!p.ok) throw new Error(p.code);
  };

  it("обычный заказ — файлы языка покупателя, «Все языки» — все", async () => {
    const one = await buyer();
    const o1 = await order(one, [book]);
    await pay(o1.id, "al-one");
    expect(await filesOf(one)).toEqual(["Тетрадь.pdf"]);

    const all = await buyer();
    const o2 = await order(all, [book]);
    await setAllLangs(asA(), { botId: A, orderId: o2.id, on: true, by: "bot" });
    await pay(o2.id, "al-all");
    expect(
      (
        await pg.query<{ all_langs: boolean }>(
          "select all_langs from v4.access where order_id = $1",
          [o2.id],
        )
      ).rows,
    ).toEqual([{ all_langs: true }]);
    expect(await filesOf(all)).toEqual(["Дәптер.pdf", "Ответы.pdf", "Тетрадь.pdf"]);
  });
});
