import { describe, expect, it } from "vitest";
import { legacySalesOpen, storefrontAllows, storefrontOpen } from "./access";

describe("доступ к витрине по модулям", () => {
  it("без магазина закрыто всё", () => {
    const m = { web_storefront: true, telegram_mini_app: true, legal_docs: true };
    for (const p of ["info", "catalog", "web_handoff", "mini_app", "legal", "order"] as const)
      expect(storefrontAllows(m, p)).toBe(false);
  });

  it("только базовый пакет: юр. страницы есть, витрины и Mini App нет", () => {
    const m = { shop: true, legal_docs: true };
    expect(storefrontAllows(m, "catalog")).toBe(false);
    expect(storefrontAllows(m, "web_handoff")).toBe(false);
    expect(storefrontAllows(m, "mini_app")).toBe(false);
    expect(storefrontAllows(m, "legal")).toBe(true);
    expect(storefrontAllows(m, "info")).toBe(true);
  });

  it("страница заказа и её шапка открыты при любом магазине (ссылка из Direct/WhatsApp)", () => {
    expect(storefrontAllows({ shop: true }, "order")).toBe(true);
    expect(storefrontAllows({ shop: true }, "info")).toBe(true);
    expect(storefrontAllows({ shop: true }, "catalog")).toBe(false);
    expect(storefrontAllows({ shop: true }, "legal")).toBe(false);
    expect(storefrontAllows({ legal_docs: true }, "order")).toBe(false);
  });

  it("итоги розыгрыша открыты по модулю giveaways, витрина не нужна", () => {
    expect(storefrontAllows({ shop: true, giveaways: true }, "giveaway")).toBe(true);
    expect(storefrontAllows({ shop: true, giveaways: true }, "info")).toBe(true);
    expect(storefrontAllows({ shop: true }, "giveaway")).toBe(false);
    expect(storefrontAllows({ giveaways: true }, "giveaway")).toBe(false);
  });

  it("веб-витрина: каталог и корзина с сайта, но не Mini App", () => {
    const m = { shop: true, web_storefront: true };
    expect(storefrontAllows(m, "catalog")).toBe(true);
    expect(storefrontAllows(m, "web_handoff")).toBe(true);
    expect(storefrontAllows(m, "mini_app")).toBe(false);
  });

  it("квиз открыт там же, где каталог, и только с модулем quiz", () => {
    expect(storefrontAllows({ shop: true, web_storefront: true, quiz: true }, "quiz")).toBe(true);
    expect(storefrontAllows({ shop: true, telegram_mini_app: true, quiz: true }, "quiz")).toBe(
      true,
    );
    expect(storefrontAllows({ shop: true, web_storefront: true }, "quiz")).toBe(false);
    expect(storefrontAllows({ shop: true, quiz: true }, "quiz")).toBe(false);
    expect(storefrontAllows({ web_storefront: true, quiz: true }, "quiz")).toBe(false);
  });

  it("Mini App: каталог и оформление в Telegram, но не корзина с сайта", () => {
    const m = { shop: true, telegram_mini_app: true };
    expect(storefrontAllows(m, "catalog")).toBe(true);
    expect(storefrontAllows(m, "mini_app")).toBe(true);
    expect(storefrontAllows(m, "web_handoff")).toBe(false);
    expect(storefrontAllows(m, "legal")).toBe(false);
  });
});

describe("витрина клиента открыта или «не найдена»", () => {
  const shop = {
    archived: false,
    settings: { served_by: "v2" as const },
    modules: { shop: true, web_storefront: true, legal_docs: true },
  };

  it("нет клиента, архив, клиент v1 — не найдена", () => {
    expect(storefrontOpen(null, "info")).toBe(false);
    expect(storefrontOpen({ ...shop, archived: true }, "catalog")).toBe(false);
    expect(storefrontOpen({ ...shop, settings: { served_by: "v1" } }, "catalog")).toBe(false);
    expect(storefrontOpen({ ...shop, settings: {} }, "catalog")).toBe(false);
    expect(storefrontOpen({ ...shop, settings: { served_by: "v4" } }, "catalog")).toBe(true);
  });

  it("магазин на v4: продажа по пути v3 (сертификат, оплата заказа v3) закрыта", () => {
    expect(legacySalesOpen({ settings: { served_by: "v2" } })).toBe(true);
    expect(legacySalesOpen({ settings: { served_by: "v4" } })).toBe(false);
    expect(legacySalesOpen(null)).toBe(false);
  });

  it("сертификат и оплата заказа на сайте проверяют legacySalesOpen", async () => {
    const { readFileSync } = await import("node:fs");
    const gift = readFileSync("src/app/storefront/gift.functions.ts", "utf8");
    const checkout = readFileSync("src/app/storefront/checkout.functions.ts", "utf8");
    expect(/async function giftCtx[\s\S]*?legacySalesOpen\(/.test(gift)).toBe(true);
    expect(/async function orderCtx[\s\S]*?legacySalesOpen\(/.test(checkout)).toBe(true);
  });

  it("магазин на v4 продаёт сертификат своим товаром, а не путём v3 (19.6)", async () => {
    const { readFileSync } = await import("node:fs");
    const gift = readFileSync("src/app/storefront/gift.functions.ts", "utf8");
    const v4Branch = gift.slice(gift.indexOf("const offer = (await v4Offers"));
    expect(v4Branch.indexOf("placeWebOrder")).toBeGreaterThan(0);
    expect(v4Branch.indexOf("placeWebOrder")).toBeLessThan(v4Branch.indexOf("placeGiftOrder"));
    expect(/if \(!legacySalesOpen\(t\)\) return \{ ctx, v4: true/.test(gift)).toBe(true);
  });

  it("шапка открыта по юр. страницам, каталог — только с оплаченной витриной", () => {
    const basic = { ...shop, modules: { shop: true, legal_docs: true } };
    expect(storefrontOpen(basic, "info")).toBe(true);
    expect(storefrontOpen(basic, "catalog")).toBe(false);
    expect(storefrontOpen(shop, "catalog")).toBe(true);
  });
});
