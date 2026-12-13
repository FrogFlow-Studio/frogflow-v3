import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { createOrder, recordPayment } from "@/v4/core/money/money";
import { docRows, orderDocument, saveBuyerLegal } from "@/v4/core/order-docs";
import { v4OrderDocPdf, v4OrderLegal } from "./v4-docs.server";

/**
 * Счёт и акт для организации (136): реквизиты покупателя на заказе с условием
 * на rev, строки документа сходятся с суммой заказа, акт — только по
 * оплаченному, PDF собирается на 4 языках с кириллицей и казахскими буквами.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a136";
const B = "bbbbbbbb-0000-4000-8000-00000000b136";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const ctx = {
  tenant: { id: A, name: "Гүлдер дүкені" },
  db: null,
  timezone: "Asia/Almaty",
} as never;
let orderId = "";

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const buyer = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', 'Айгуль') returning id",
      [A],
    )
  ).rows[0]!.id;
  const ids: string[] = [];
  for (const [title, price] of [
    ["Букет «Әсем»", 1_500_000],
    ["Открытка", 50_000],
  ] as const)
    ids.push(
      (
        await pg.query<{ id: string }>(
          "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, $2, 'file', $3) returning id",
          [A, title, price],
        )
      ).rows[0]!.id,
    );
  const o = await createOrder(db(), {
    botId: A,
    buyerId: buyer,
    country: "KZ",
    productIds: [ids[0]!, ids[0]!, ids[1]!],
    by: "seller",
  });
  if (!o.ok) throw new Error(o.code);
  orderId = o.value.id;
}, 60_000);
afterAll(async () => pg?.close());

const legal = (rev: number | null, company = "ТОО «Ромашка»") =>
  saveBuyerLegal(db(), {
    botId: A,
    orderId,
    company,
    taxId: "123456789012",
    address: "Алматы, Абая 1",
    rev,
    by: "seller",
  });

describe("реквизиты покупателя", () => {
  it("первая запись, правка по rev, устаревшая правка — stale, пустое название — отказ", async () => {
    expect(await legal(null)).toEqual({ ok: true, value: 1 });
    expect(await legal(null)).toEqual({ ok: true, value: "stale" }); // уже есть
    expect(await legal(1, "ТОО «Ромашка-2»")).toEqual({ ok: true, value: 2 });
    expect(await legal(1)).toEqual({ ok: true, value: "stale" });
    expect((await legal(2, "   ")).ok).toBe(false);
    const d = await orderDocument(db(), A, orderId);
    expect(d?.legal).toEqual({
      company: "ТОО «Ромашка-2»",
      taxId: "123456789012",
      address: "Алматы, Абая 1",
      rev: 2,
    });
  });

  it("чужой магазин заказ не видит", async () => {
    expect(await orderDocument(pgliteV4(pg, { botId: B }), B, orderId)).toBeNull();
  });
});

describe("строки документа", () => {
  it("одинаковые позиции — одной строкой с количеством, итог равен сумме заказа", async () => {
    const d = (await orderDocument(db(), A, orderId))!;
    const rows = docRows(d, "ru");
    expect(rows.slice(0, 2)).toEqual([
      { title: "Букет «Әсем»", qty: 2, priceMinor: 1_500_000, sumMinor: 3_000_000 },
      { title: "Открытка", qty: 1, priceMinor: 50_000, sumMinor: 50_000 },
    ]);
    expect(rows.reduce((a, r) => a + r.sumMinor, 0)).toBe(d.totalMinor);
  });

  it("скидка — одной строкой, чтобы итог сошёлся", () => {
    const rows = docRows(
      {
        no: 1,
        createdAt: "",
        status: "open",
        currency: "KZT",
        totalMinor: 900,
        deliveryMinor: 100,
        paidMinor: 0,
        moneyState: "unpaid",
        buyerName: null,
        lines: [{ title: "x", priceMinor: 1000, qty: 1 }],
        legal: null,
      },
      "kk",
    );
    expect(rows.map((r) => [r.title, r.sumMinor])).toEqual([
      ["x", 1000],
      ["Жеткізу", 100],
      ["Жеңілдік", -200],
    ]);
  });
});

describe("PDF", () => {
  it("счёт до оплаты; акт — только после полной оплаты", async () => {
    const deps = {
      db: db(),
      requisites: async () => ({
        requisites: "ИП Гүлдер\nБИН 990101300123\nIBAN KZ00",
        vat: "12",
      }),
    };
    expect((await v4OrderLegal(ctx, orderId, db()))?.canAct).toBe(false);
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const r = await v4OrderDocPdf(ctx, { orderId, kind: "invoice", lang }, deps);
      if (!r.ok) throw new Error(r.code);
      expect(r.filename).toMatch(/^invoice-\d+\.pdf$/);
      const pdf = await PDFDocument.load(Buffer.from(r.base64, "base64"));
      expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
      expect(pdf.getTitle()).toContain(String((await orderDocument(db(), A, orderId))!.no));
    }
    expect(await v4OrderDocPdf(ctx, { orderId, kind: "act", lang: "ru" }, deps)).toEqual({
      ok: false,
      code: "bad_status",
    });
    const paid = await recordPayment(db(), {
      botId: A,
      orderId,
      amountMinor: 3_050_000,
      currency: "KZT",
      method: "transfer",
      externalRef: "inv-1",
      by: "seller",
    });
    if (!paid.ok) throw new Error(paid.code);
    expect((await v4OrderLegal(ctx, orderId, db()))?.canAct).toBe(true);
    const act = await v4OrderDocPdf(ctx, { orderId, kind: "act", lang: "kk" }, deps);
    expect(act.ok && act.filename.startsWith("act-")).toBe(true);
  });

  it("без реквизитов покупателя — no_legal; нет заказа — not_found", async () => {
    const any = await pg.query<{ buyer_id: string; product_id: string }>(
      "select o.buyer_id, i.product_id from v4.orders o join v4.order_items i on i.order_id = o.id where o.id = $1 limit 1",
      [orderId],
    );
    const bare = await createOrder(db(), {
      botId: A,
      buyerId: any.rows[0]!.buyer_id,
      country: "KZ",
      productIds: [any.rows[0]!.product_id],
      by: "seller",
    });
    if (!bare.ok) throw new Error(bare.code);
    expect(
      await v4OrderDocPdf(
        ctx,
        { orderId: bare.value.id, kind: "invoice", lang: "ru" },
        { db: db(), requisites: async () => ({ requisites: "", vat: "" }) },
      ),
    ).toEqual({ ok: false, code: "no_legal" });
    expect(
      await v4OrderDocPdf(
        ctx,
        { orderId: "00000000-0000-4000-8000-000000000000", kind: "invoice", lang: "ru" },
        { db: db(), requisites: async () => ({ requisites: "", vat: "" }) },
      ),
    ).toEqual({ ok: false, code: "not_found" });
  });
});
