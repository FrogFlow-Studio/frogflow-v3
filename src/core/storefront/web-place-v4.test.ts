import { describe, expect, it } from "vitest";
import { cartProductIds } from "./web-place";

describe("корзина сайта → заказ v4", () => {
  it("вариант товара не теряется: в заказ идёт id варианта, количество — повтором", () => {
    expect(
      cartProductIds([
        { product_id: "p1", product_variant_id: "v1", quantity: 2 },
        { product_id: "p2", product_variant_id: null, quantity: 1 },
        { product_id: "", quantity: 1 },
      ]),
    ).toEqual(["v1", "v1", "p2"]);
  });
});
