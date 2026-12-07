import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { prodamusOrderUrl } from "./payment";
import { prodamusConfig, prodamusItemTitle, prodamusSign } from "./prodamus";

/**
 * AATeach 06.12, заказ #4268: после #319 в ссылке стояло «573. Новогодний
 * фотостенд — заказ #4268», и форма *.proeducation.kz отвечала «Ошибка подписи
 * передаваемых данных. Оплата отменена». До #319 с «Заказ #N» оплаты шли.
 */
describe("позиция в ссылке Продамуса", () => {
  const cfg = prodamusConfig(
    {
      prodamus_enabled: "true",
      prodamus_form_url: "https://aa-teach.proeducation.kz",
      prodamus_secret_key: "k".repeat(64),
      prodamus_rate: "3.75",
    },
    true,
  );

  it("только «Заказ #N», без названия товара, и подпись сходится с параметрами ссылки", async () => {
    if (!cfg.ready) throw new Error("касса не готова");
    const db = fakeDb();
    db.tables.order_items = [
      { id: "i1", order_id: 7315, name_snapshot: "573. Новогодний фотостенд", quantity: 1 },
    ];
    const ctx = {
      tenant: { id: "0bac1f86-5231-4e57-838d-2faa44d427e7", modules: { prodamus: true } },
      db,
      appUrl: "https://www.frogflow.tech",
    } as unknown as TenantContext;
    const link = await prodamusOrderUrl(ctx, cfg, {
      orderId: 7315,
      no: 4268,
      due: 267,
      currency: "RUB",
      back: "https://t.me/bot",
    });
    const q = new URL(link!.url).searchParams;
    expect(q.get("products[0][name]")).toBe("Заказ #4268");
    expect(q.get("products[0][price]")).toBe("1002.00");
    // Подпись — по тем же значениям, что увидит форма.
    const data: Record<string, unknown> = {};
    const products: Record<string, string> = {};
    for (const [k, v] of q) {
      const m = /^products\[0\]\[(\w+)\]$/.exec(k);
      if (m) products[m[1]!] = v;
      else if (k !== "signature") data[k] = v;
    }
    data.products = [products];
    expect(q.get("signature")).toBe(prodamusSign(data, cfg.secretKey));
  });

  it("галочка «Название в форме»: название без знаков и «Заказ #N», подпись сходится", async () => {
    const on = prodamusConfig(
      {
        prodamus_enabled: "true",
        prodamus_form_url: "https://aa-teach.proeducation.kz",
        prodamus_secret_key: "k".repeat(64),
        prodamus_rate: "3.75",
        prodamus_item_name: "true",
      },
      true,
    );
    if (!on.ready) throw new Error("касса не готова");
    const ctx = {
      tenant: { id: "0bac1f86-5231-4e57-838d-2faa44d427e7", modules: { prodamus: true } },
      db: fakeDb(),
      appUrl: "https://www.frogflow.tech",
    } as unknown as TenantContext;
    const link = await prodamusOrderUrl(ctx, on, {
      orderId: 7315,
      no: 4268,
      due: 267,
      currency: "RUB",
      back: "https://t.me/bot",
      items: ["573. Новогодний  фотостенд — «А4» ", "Ёлка/шар"],
    });
    const q = new URL(link!.url).searchParams;
    expect(q.get("products[0][name]")).toBe("573 Новогодний фотостенд А4 Ёлка шар Заказ #4268");
    const data: Record<string, unknown> = {};
    const products: Record<string, string> = {};
    for (const [k, v] of q) {
      const m = /^products\[0\]\[(\w+)\]$/.exec(k);
      if (m) products[m[1]!] = v;
      else if (k !== "signature") data[k] = v;
    }
    data.products = [products];
    expect(q.get("signature")).toBe(prodamusSign(data, on.secretKey));
  });

  it("название: без позиций — только «Заказ #N», длинное — до 100 знаков", () => {
    expect(prodamusItemTitle([], 7)).toBe("Заказ #7");
    expect(prodamusItemTitle(["—«»"], 7)).toBe("Заказ #7");
    const long = prodamusItemTitle(["Я".repeat(300)], 7);
    expect(long).toBe(`${"Я".repeat(100)} Заказ #7`);
  });
});
