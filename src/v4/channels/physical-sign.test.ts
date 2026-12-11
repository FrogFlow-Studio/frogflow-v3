import { describe, expect, it } from "vitest";
import { buttonShop } from "./shop-hook";

/**
 * Разбор 3.5: «вещь» — один признак, `physical` у товаров магазина. Ниша цветов
 * больше не делает весь магазин вещью: она добавляет только свои шаги букета.
 */
describe("признак вещи один", () => {
  const handover = { pickup: true, delivery: true, zones: [], dates: [], today: "2026-12-11" };
  const facts = (physical: boolean) => ({ methods: [], home: "KZ", physical });

  it("цветы без вещей в каталоге — шага получения нет, шаги букета остаются", () => {
    const shop = buttonShop({ vertical: "flowers" }, facts(false), handover);
    expect(shop.physical).toBe(false);
    expect(shop.flowers).toBe(true);
  });

  it("вещь в каталоге — шаг получения в любой нише", () => {
    expect(buttonShop({ vertical: "courses" }, facts(true), handover).physical).toBe(true);
    expect(buttonShop({ vertical: "flowers" }, facts(true), handover).physical).toBe(true);
  });
});
