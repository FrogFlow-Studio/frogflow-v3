import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { createOrder, recordPayment } from "@/v4/core/money/money";
import { v4StoreExtras, v4StoreRows } from "@/core/storefront/v4-catalog";
import { planV4Reorder, v4BuyerPage, v4OrdersOf, v4TelegramBuyer } from "./v4-buyer.server";

/**
 * Вопрос 3 (13.12): «Мои заказы», баллы, обращения и «Повторить заказ» Mini App
 * магазина v4 — из книги v4 (154, buyer_page), не из v3.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000015b1";
let pg: PGlite;
let buyer: string;
const p = {} as Record<"cup" | "guide" | "course" | "var", string>;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query(
    "insert into v4.shops (bot_id, base_currency, points_earn_pct, points_redeem_pct) values ($1, 'KZT', 5, 30)",
    [A],
  );
  const add = async (title: string, price: number, extra = "false", parent: string | null = null) =>
    (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, title, kind, base_price_minor, physical, parent_id, variant_label)
         values ($1, $2, 'file', $3, ${extra}, $4, $5) returning id`,
        [A, title, price, parent, parent ? "Большой" : null],
      )
    ).rows[0]!.id;
  p.cup = await add("Кружка", 300000, "true");
  p.guide = await add("Гайд", 100000);
  p.course = await add("Курс", 900000);
  p.var = await add("Курс", 1200000, "false", p.course);
  for (const pid of [p.guide, p.var])
    await pg.query(
      "insert into v4.product_files (bot_id, product_id, language, storage_path, file_name) values ($1, $2, 'ru', $3, 'f.pdf')",
      [A, pid, `${A}/${pid}.pdf`],
    );
  buyer = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', 'ru') returning id",
      [A],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', '777', $2)",
    [A, buyer],
  );
  const db = pgliteV4(pg, { botId: A });
  const paid = await createOrder(db, {
    botId: A,
    buyerId: buyer,
    country: "KZ",
    productIds: [p.cup, p.cup],
    by: "bot",
  });
  if (!paid.ok) throw new Error(paid.code);
  const pay = await recordPayment(db, {
    botId: A,
    orderId: paid.value.id,
    amountMinor: paid.value.totalMinor,
    currency: "KZT",
    method: "transfer",
    externalRef: "t-1",
    by: "t",
  });
  if (!pay.ok) throw new Error(pay.code);
  const open = await createOrder(db, {
    botId: A,
    buyerId: buyer,
    country: "KZ",
    productIds: [p.guide, p.var],
    by: "bot",
  });
  if (!open.ok) throw new Error(open.code);
  await pg.query(
    "insert into v4.tickets (bot_id, no, buyer_id, subject, status) values ($1, 1, $2, 'Где посылка?', 'open')",
    [A, buyer],
  );
}, 60_000);
afterAll(async () => pg.close());

describe("Mini App магазина v4 — «Мои заказы»", () => {
  it("покупатель по Telegram id без создания строки; чужой id — null", async () => {
    const db = pgliteV4(pg, { botId: A });
    expect(await v4TelegramBuyer(db, A, 777)).toBe(buyer);
    expect(await v4TelegramBuyer(db, A, 778)).toBeNull();
    const n = await pg.query<{ n: number }>(
      "select count(*)::int as n from v4.buyers where bot_id = $1",
      [A],
    );
    expect(n.rows[0]!.n).toBe(1);
  });

  it("заказы: номер, сумма, состояние подписью v3, состав со штуками", async () => {
    const page = await v4BuyerPage(pgliteV4(pg, { botId: A }), A, buyer);
    const orders = v4OrdersOf(page);
    expect(orders).toHaveLength(2);
    const [open, paid] = orders as [(typeof orders)[0], (typeof orders)[0]];
    expect(open).toMatchObject({ status: "awaiting_payment", total: 13000, currency: "KZT" });
    expect(open.items).toEqual([
      { name: "Гайд", qty: 1 },
      { name: "Курс", qty: 1 },
    ]);
    expect(paid.total).toBe(6000);
    expect(["paid", "delivered"]).toContain(paid.status);
    expect(paid.items).toContainEqual({ name: "Кружка", qty: 2 });
  });

  it("баллы и обращения: проценты магазина, тема и статус", async () => {
    const page = await v4BuyerPage(pgliteV4(pg, { botId: A }), A, buyer);
    expect(Number(page.points.earn_pct)).toBe(5);
    expect(Number(page.points.redeem_pct)).toBe(30);
    expect(page.tickets).toMatchObject([{ no: 1, status: "open", subject: "Где посылка?" }]);
    expect(page.tickets_total).toBe(1);
  });

  it("«Повторить заказ»: вариант находится у основного товара, штуки сохраняются", async () => {
    const db = pgliteV4(pg, { botId: A });
    const page = await v4BuyerPage(db, A, buyer);
    const plan = planV4Reorder(
      [...page.orders[1]!.items, ...page.orders[0]!.items],
      await v4StoreRows(db, A),
      await v4StoreExtras(db, A),
      A,
    );
    expect(plan.skipped).toEqual([]);
    expect(plan.lines).toContainEqual(
      expect.objectContaining({ productId: p.cup, variantId: null, qty: 2, price: 3000 }),
    );
    expect(plan.lines).toContainEqual(
      expect.objectContaining({ productId: p.course, variantId: p.var, name: "Курс (Большой)" }),
    );
  });

  it("снятый товар — «gone»", async () => {
    const db = pgliteV4(pg, { botId: A });
    const plan = planV4Reorder(
      [{ product_id: "00000000-0000-4000-8000-000000000000", title: "Старое", qty: 1 }],
      await v4StoreRows(db, A),
      await v4StoreExtras(db, A),
      A,
    );
    expect(plan.skipped).toEqual([{ name: "Старое", reason: "gone" }]);
  });
});
