import { describe, expect, it } from "vitest";
import { RECIPES } from "./recipes";

/** Откат шире (этап 3): заметки, дела, порог заказа, бесплатная доставка, серии сообщений. */

const reader = (answers: Record<string, unknown>) => async (name: string) => answers[name];

describe("откат помощника: новые рецепты", () => {
  it("заметка к заказу — прежний текст, пустая — null", async () => {
    const after = await RECIPES.orderNoteFn!(
      { id: 152, note: "позвонить" },
      reader({ orderFn: { order: { id: 152, admin_note: null } } }),
    );
    expect(await after!(null)).toEqual({ name: "orderNoteFn", data: { id: 152, note: null } });
  });

  it("новое дело — убрать его же по id", async () => {
    const after = await RECIPES.addSellerTodoFn!({ id: "t-1", text: "коробки" }, reader({}));
    expect(await after!(null)).toEqual({ name: "removeSellerTodoFn", data: { id: "t-1" } });
  });

  it("бесплатная доставка: общий порог и только заданные пороги зон", async () => {
    const after = await RECIPES.saveFreeDeliveryFn!(
      { general: 20000, zones: {} },
      reader({
        freeDeliveryFn: {
          general: 15000,
          zones: [
            { id: "z1", name: "Центр", from: 10000 },
            { id: "z2", name: "Пригород", from: 0 },
          ],
        },
      }),
    );
    expect(await after!(null)).toEqual({
      name: "saveFreeDeliveryFn",
      data: { general: 15000, zones: { z1: 10000 } },
    });
  });

  it("минимальная сумма заказа", async () => {
    const after = await RECIPES.saveMinOrderFn!(
      { amount: 3000 },
      reader({ minOrderFn: { amount: 0, currency: "KZT" } }),
    );
    expect(await after!(null)).toEqual({ name: "saveMinOrderFn", data: { amount: 0 } });
  });

  it("серия «возврат ушедших»: настроенная — целиком; ни разу не настроенная — отката нет", async () => {
    const cfg = { enabled: false, days1: 30, text1: "Скучаем", days2: null, text2: "", promo: "" };
    const after = await RECIPES.saveWinbackFn!({}, reader({ winbackFn: { ...cfg, extra: 1 } }));
    expect(await after!(null)).toEqual({ name: "saveWinbackFn", data: cfg });
    expect(
      await RECIPES.saveWinbackFn!({}, reader({ winbackFn: { ...cfg, text1: "" } })),
    ).toBeNull();
  });

  it("воронка: шаги без лишних полей", async () => {
    const after = await RECIPES.saveFunnelFn!(
      {},
      reader({
        funnelFn: {
          enabled: true,
          stopOnOrder: true,
          steps: [{ afterHours: 2, text: "Привет", catalogButton: false, id: "x" }],
        },
      }),
    );
    expect(await after!(null)).toEqual({
      name: "saveFunnelFn",
      data: {
        enabled: true,
        stopOnOrder: true,
        steps: [{ afterHours: 2, text: "Привет", catalogButton: false }],
      },
    });
  });
});
