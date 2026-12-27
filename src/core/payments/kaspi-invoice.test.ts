import { describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { fakeDb } from "../../../tests/fake-db";
import { expireWebOrders } from "@/core/storefront/web-expire";
import { normalizeNtin, ntinKey } from "@/core/catalog/ntin";
import {
  formatKaspiPhone,
  invoiceForSeller,
  KASPI_INVOICE_KEY,
  kaspiInvoiceFor,
  kaspiInvoiceOrderIds,
  loadOrderInvoice,
  markKaspiInvoicePaid,
  maskKaspiPhone,
  noRequisitesReminder,
  normalizeBin,
  normalizeKaspiPhone,
  orderInvoiceKey,
  parseBinAnswer,
  parseKaspiInvoice,
  saveOrderInvoice,
  serializeKaspiInvoice,
} from "./kaspi-invoice";

const T = "11111111-2222-3333-4444-555555555555";
const P = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

function setup(opts: { v2?: boolean; on?: boolean } = {}) {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings =
    opts.on === false
      ? []
      : [
          {
            bot_id: T,
            key: KASPI_INVOICE_KEY,
            value: serializeKaspiInvoice({ on: true, bin: true }),
          },
        ];
  db.tables.zernio_logs = [];
  db.tables.orders = [];
  const ctx = {
    tenant: { id: T, modules: {}, settings: opts.v2 === false ? {} : { served_by: "v2" } },
    db,
    timezone: "Asia/Almaty",
  } as unknown as TenantContext;
  return { ctx, db };
}

describe("номер для счёта Kaspi", () => {
  it("принимает казахстанский мобильный в любом привычном виде", () => {
    for (const raw of ["+7 777 123 45 67", "8 (777) 123-45-67", "77771234567", "7771234567"])
      expect(normalizeKaspiPhone(raw), raw).toBe("+77771234567");
  });

  it("российский, короткий, с буквами или пустой — нет: Kaspi на такой счёт не выставит", () => {
    for (const raw of ["+7 999 123 45 67", "12345", "мой номер 87771234567", "", null])
      expect(normalizeKaspiPhone(raw), String(raw)).toBeNull();
  });

  it("продавцу — с пробелами, на странице заказа — только последние цифры", () => {
    expect(formatKaspiPhone("+77771234567")).toBe("+7 777 123 45 67");
    expect(maskKaspiPhone("+77771234567")).toBe("+7 *** *** 45 67");
  });
});

describe("БИН и название для счёт-фактуры", () => {
  it("12 цифр и название в любом порядке, цифры можно с пробелами", () => {
    expect(parseBinAnswer("123456789012 ТОО Ромашка")).toEqual({
      bin: "123456789012",
      company: "ТОО Ромашка",
    });
    expect(parseBinAnswer("ИП Асель, 1234 5678 9012")).toEqual({
      bin: "123456789012",
      company: "ИП Асель",
    });
    expect(parseBinAnswer("123456789012")).toEqual({ bin: "123456789012", company: null });
  });

  it("не 12 цифр — не БИН", () => {
    expect(parseBinAnswer("ТОО Ромашка")).toBeNull();
    expect(parseBinAnswer("12345678901 ТОО")).toBeNull();
    expect(normalizeBin("1234567890123")).toBeNull();
    expect(normalizeBin(" 1234 5678 9012 ")).toBe("123456789012");
  });

  it("НТИН — 8–14 цифр, пробелы и дефисы не мешают", () => {
    expect(normalizeNtin("4870 2000 1234 5")).toBe("4870200012345");
    expect(normalizeNtin("12-34")).toBeNull();
    expect(normalizeNtin("abc")).toBeNull();
  });
});

describe("настройка магазина", () => {
  it("по умолчанию выключена; включённая спрашивает БИН, пока продавец не снимет галочку", () => {
    expect(parseKaspiInvoice(null)).toEqual({ on: false, bin: false });
    expect(parseKaspiInvoice('{"on":true}')).toEqual({ on: true, bin: true });
    expect(parseKaspiInvoice('{"on":true,"bin":false}')).toEqual({ on: true, bin: false });
    expect(parseKaspiInvoice("мусор")).toEqual({ on: false, bin: false });
  });

  it("действует только для заказа в тенге и только у клиента новой платформы", async () => {
    expect(await kaspiInvoiceFor(setup().ctx, "KZT")).toEqual({ on: true, bin: true });
    expect(await kaspiInvoiceFor(setup().ctx, "RUB")).toBeNull();
    expect(await kaspiInvoiceFor(setup({ v2: false }).ctx, "KZT")).toBeNull();
    expect(await kaspiInvoiceFor(setup({ on: false }).ctx, "KZT")).toBeNull();
  });
});

describe("данные счёта по заказу", () => {
  it("записываются и читаются; в журнал заказа — только замаскированный номер", async () => {
    const { ctx, db } = setup();
    await saveOrderInvoice(ctx, 7, { phone: "+77771234567", bin: "123456789012", company: "ТОО" });
    expect(await loadOrderInvoice(ctx, 7)).toEqual({
      phone: "+77771234567",
      bin: "123456789012",
      company: "ТОО",
    });
    expect(await loadOrderInvoice(ctx, 8)).toBeNull();
    const log = JSON.stringify(db.tables.zernio_logs);
    expect(log).toContain("kaspi_invoice");
    expect(log).not.toContain("77771234567");
    expect(log).not.toContain("123456789012");
    // Повтор (покупатель поправил номер) переписывает, а не задваивает.
    await saveOrderInvoice(ctx, 7, { phone: "+77015551234", bin: null, company: null });
    expect((await loadOrderInvoice(ctx, 7))?.phone).toBe("+77015551234");
    expect(db.tables.app_settings!.filter((r) => r.key === orderInvoiceKey(7))).toHaveLength(1);
    expect(await kaspiInvoiceOrderIds(ctx, [6, 7, 8])).toEqual(new Set([7]));
  });

  it("продавцу: номер, БИН, сумма и позиции с НТИН; без НТИН — так и сказано", async () => {
    const { ctx, db } = setup();
    db.tables.app_settings!.push({ bot_id: T, key: ntinKey(P), value: "4870200012345" });
    await saveOrderInvoice(ctx, 3, {
      phone: "+77771234567",
      bin: "123456789012",
      company: "ТОО Ромашка",
    });
    const r = await invoiceForSeller(ctx, {
      id: 3,
      total: 11500,
      currency: "KZT",
      fulfillment_kind: "physical",
      delivery_fee: 1000,
      paid_amount: 0,
      order_items: [
        { product_id: P, name_snapshot: "Духи 50 мл", quantity: 2, price_snapshot: 5000 },
        { product_id: null, name_snapshot: "Упаковка", quantity: 1, price_snapshot: 1000 },
      ],
    });
    expect(r?.due).toBe(11500);
    const text = r!.lines.join("\n");
    expect(text).toContain("+7 777 123 45 67");
    expect(text).toContain("БИН/ИИН 123456789012, ТОО Ромашка");
    expect(text).toContain("Духи 50 мл — 2 шт × 5000 ₸ — НТИН 4870200012345");
    expect(text).toContain("Упаковка — 1 шт × 1000 ₸ — НТИН не указан");
    expect(text).toContain("Доставка");
    expect(text).toContain("Скидка: −500 ₸");
  });
});

describe("«Счёт Kaspi оплачен»", () => {
  const order = (over: Record<string, unknown> = {}) => ({
    id: 5,
    bot_id: T,
    status: "awaiting_payment",
    total: 30000,
    paid_amount: 0,
    fulfillment_kind: "physical",
    currency: "KZT",
    ...over,
  });

  it("вносит сумму один раз и переводит заказ в работу; второе нажатие ничего не вносит", async () => {
    const { ctx, db } = setup();
    db.tables.orders = [order()];
    expect(await markKaspiInvoicePaid(ctx, 5, "admin:aigerim")).toEqual({
      ok: true,
      recorded: 30000,
    });
    expect(db.tables.orders![0]).toMatchObject({ status: "accepted", paid_amount: 30000 });
    expect(await markKaspiInvoicePaid(ctx, 5, "admin:aigerim")).toEqual({
      ok: false,
      reason: "paid",
    });
    expect(db.tables.orders![0]!.paid_amount).toBe(30000);
    const payments = db.tables.zernio_logs!.filter((r) => r.event_type === "order.payment");
    expect(payments).toHaveLength(1);
  });

  it("отменённый заказ не принимает оплату", async () => {
    const { ctx, db } = setup();
    db.tables.orders = [order({ status: "cancelled" })];
    expect(await markKaspiInvoicePaid(ctx, 5)).toEqual({ ok: false, reason: "closed" });
    expect(db.tables.orders![0]!.paid_amount).toBe(0);
  });
});

describe("уборка и напоминания не трогают заказы на счёт", () => {
  it("заказ с сайта на счёт Kaspi не отменяется через сутки, обычный — отменяется", async () => {
    const { ctx, db } = setup();
    const old = new Date(Date.now() - 30 * 3600_000).toISOString();
    const row = (id: number) => ({
      id,
      bot_id: T,
      platform: "web",
      status: "awaiting_payment",
      payment_proof_path: null,
      paid_amount: 0,
      total: 1000,
      currency: "KZT",
      fulfillment_kind: "physical",
      created_at: old,
      promo_code: null,
      points_used: 0,
      gift_certificate_code: null,
      telegram_id: -1,
    });
    db.tables.orders = [row(1), row(2)];
    db.tables.order_items = [];
    await saveOrderInvoice(ctx, 2, { phone: "+77771234567", bin: null, company: null });
    await expireWebOrders(ctx);
    expect(db.tables.orders.find((o) => o.id === 2)!.status).toBe("awaiting_payment");
    expect(db.tables.orders.find((o) => o.id === 1)!.status).toBe("cancelled");
  });

  it("при включённом режиме напоминание с реквизитами не уходит по заказам в тенге", async () => {
    const { ctx } = setup();
    expect(
      await noRequisitesReminder(ctx, [
        { id: 1, currency: "KZT" },
        { id: 2, currency: "RUB" },
      ]),
    ).toEqual(new Set([1]));
    const off = setup({ on: false });
    await saveOrderInvoice(off.ctx, 3, { phone: "+77771234567", bin: null, company: null });
    expect(
      await noRequisitesReminder(off.ctx, [
        { id: 3, currency: "KZT" },
        { id: 4, currency: "KZT" },
      ]),
    ).toEqual(new Set([3]));
  });
});
