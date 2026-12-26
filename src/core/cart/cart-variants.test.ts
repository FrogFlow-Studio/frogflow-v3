import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Customer } from "@/core/customers/customers";
import { addToCart } from "./cart";

const BOT = "00000000-0000-0000-0000-0000000000ca";

function setup() {
  const db = fakeDb();
  db.tables.products = [
    {
      id: "cake",
      bot_id: BOT,
      is_active: true,
      stock_quantity: null,
      fulfillment_kind: "physical",
      product_material_files: [],
    },
  ];
  db.tables.product_variants = [
    { id: "v-small", product_id: "cake", name: "1 кг", price: 1000 },
    { id: "v-big", product_id: "cake", name: "2 кг", price: 1800 },
  ];
  db.tables.cart_items = [];
  const ctx = { tenant: { id: BOT, modules: {} }, db } as unknown as TenantContext;
  const customer = { userKey: "ig_1", telegramId: -1, platform: "instagram" } as Customer;
  return { db, ctx, customer };
}

describe("addToCart: товар с вариантами", () => {
  it("товар с вариантами без выбранного варианта в корзину не попадает", async () => {
    // Postback можно подделать мимо показанных кнопок: без варианта заказ
    // посчитался бы по служебной «цене от» товара.
    const { db, ctx, customer } = setup();
    expect(await addToCart(ctx, customer, "cake", null)).toBe("unavailable");
    expect(await addToCart(ctx, customer, "cake")).toBe("unavailable");
    expect(db.tables.cart_items).toHaveLength(0);
  });

  it("два разных варианта — две раздельные строки корзины", async () => {
    const { db, ctx, customer } = setup();
    expect(await addToCart(ctx, customer, "cake", "v-small")).toBe("ok");
    expect(await addToCart(ctx, customer, "cake", "v-big")).toBe("ok");
    expect(db.tables.cart_items!.map((r) => r.product_variant_id)).toEqual(["v-small", "v-big"]);
  });

  it("чужой вариант к товару не прикладывается", async () => {
    const { db, ctx, customer } = setup();
    db.tables.product_variants!.push({ id: "v-other", product_id: "other", name: "x", price: 1 });
    expect(await addToCart(ctx, customer, "cake", "v-other")).toBe("unavailable");
    expect(db.tables.cart_items).toHaveLength(0);
  });

  it("цифровой товар с файлами в вариантах (variant_materials) кладётся в корзину", async () => {
    const { db, ctx, customer } = setup();
    db.tables.products!.push({
      id: "digital-vars",
      bot_id: BOT,
      is_active: true,
      stock_quantity: null,
      fulfillment_kind: "digital",
      file_path: null,
      file_url: null,
      product_material_files: [],
    });
    db.tables.product_variants!.push(
      { id: "dv-1", product_id: "digital-vars", name: "Вариант 1", price: 100 },
      { id: "dv-2", product_id: "digital-vars", name: "Вариант 2", price: 100 },
    );
    db.tables.app_settings = [
      {
        bot_id: BOT,
        key: "variant_materials:digital-vars",
        value: JSON.stringify({
          "dv-1": { filePath: "path/1.pdf", fileName: "1.pdf" },
          "Вариант 2": { filePath: "path/2.pdf", fileName: "2.pdf" },
        }),
      },
    ];
    expect(await addToCart(ctx, customer, "digital-vars", "dv-1")).toBe("ok");
    expect(await addToCart(ctx, customer, "digital-vars", "dv-2")).toBe("ok");
    expect(db.tables.cart_items!.map((r) => r.product_variant_id)).toEqual(["dv-1", "dv-2"]);
  });

  it("файлы привязаны к вариантам (material_meta): вариант без файлов не продаётся", async () => {
    const { db, ctx, customer } = setup();
    db.tables.products!.push({
      id: "grades",
      bot_id: BOT,
      is_active: true,
      stock_quantity: null,
      fulfillment_kind: "digital",
      file_path: null,
      file_url: null,
      product_material_files: [
        { language: "ru", file_path: "g1-ru.pdf", file_name: "1.pdf", sort_order: 0 },
        { language: "kk", file_path: "g1-kk.pdf", file_name: "1kk.pdf", sort_order: 1 },
      ],
    });
    db.tables.product_variants!.push(
      { id: "g-1", product_id: "grades", name: "1 класс", price: 100 },
      { id: "g-2", product_id: "grades", name: "2 класс", price: 100 },
    );
    db.tables.app_settings = [
      {
        bot_id: BOT,
        key: "material_meta:grades",
        value: JSON.stringify({
          files: {
            "g1-ru.pdf": { variant: "1 класс", note: null },
            "g1-kk.pdf": { variant: "1 класс", note: null },
          },
        }),
      },
    ];
    expect(await addToCart(ctx, customer, "grades", "g-1")).toBe("ok");
    // У «2 класса» нет ни своего файла, ни файла «для всех» — оплата без выдачи.
    expect(await addToCart(ctx, customer, "grades", "g-2")).toBe("unavailable");
    expect(db.tables.cart_items!.map((r) => r.product_variant_id)).toEqual(["g-1"]);
  });
});
