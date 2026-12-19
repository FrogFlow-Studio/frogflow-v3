import { describe, expect, it } from "vitest";
import { RECIPES } from "./recipes";

const promos = [
  {
    id: "p1",
    code: "SALE10",
    discount_type: "percent",
    discount_value: 10,
    max_uses: null,
    valid_until: null,
    is_active: true,
    once_per_buyer: false,
  },
];

describe("рецепты отката", () => {
  it("промокод изменён — вернуть прежние поля", async () => {
    const after = await RECIPES.savePromoCodeFn!({ id: "p1", isActive: false }, async () => promos);
    expect(await after!(null)).toEqual({
      name: "savePromoCodeFn",
      data: {
        id: "p1",
        code: "SALE10",
        discountType: "percent",
        discountValue: 10,
        maxUses: null,
        validUntil: null,
        isActive: true,
        oncePerBuyer: false,
      },
    });
  });

  it("промокод создан — откат удаляет именно его", async () => {
    let list: typeof promos = [];
    const after = await RECIPES.savePromoCodeFn!({ id: null, code: " new5 " }, async () => list);
    list = [...promos, { ...promos[0]!, id: "p2", code: "NEW5" }];
    expect(await after!(null)).toEqual({ name: "deletePromoCodeFn", data: { id: "p2" } });
  });

  it("текст бота: языка не было — откат удаляет его, был — возвращает", async () => {
    const after = await RECIPES.saveBotTextFn!(
      { key: "welcome", channel: "telegram", texts: { ru: "Новое", kk: "Жаңа" } },
      async () => ({ rows: [{ key: "welcome", custom: { telegram: { ru: "Старое" } } }] }),
    );
    expect(await after!(null)).toEqual({
      name: "saveBotTextFn",
      data: { key: "welcome", channel: "telegram", texts: { ru: "Старое", kk: null } },
    });
  });

  it("показ товара: прежний флаг", async () => {
    const after = await RECIPES.setProductActiveFn!({ id: "x", active: false }, async () => ({
      product: { is_active: true },
    }));
    expect(await after!(null)).toEqual({
      name: "setProductActiveFn",
      data: { id: "x", active: true },
    });
  });

  it("каждый рецепт откатывает функцией, которая есть в каталоге", async () => {
    const { ADMIN_CATALOG } = await import("@/app/assistant/catalog.gen");
    const names = new Set(ADMIN_CATALOG.map((e) => e.name));
    for (const n of Object.keys(RECIPES)) expect(names.has(n), n).toBe(true);
    for (const n of [
      "productFn",
      "storeAboutFn",
      "botTextsFn",
      "promoCodesFn",
      "deletePromoCodeFn",
    ])
      expect(names.has(n), n).toBe(true);
  });
});
