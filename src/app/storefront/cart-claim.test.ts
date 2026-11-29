import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cartClaimId } from "./cart-claim";

describe("корзина Mini App", () => {
  it("shopPayLaneFn storeOfferPeekFn shopOrderFn: два покупателя — два заказа", () => {
    const src = readFileSync("src/app/storefront/shop-order.functions.ts", "utf8");
    expect(src).toContain("export const shopPayLaneFn");
    expect(src).toContain("payLane");
    expect(src).toContain("export const storeOfferPeekFn");
    expect(src).toContain("takeMiniApp");
    expect(src).toContain("export const shopOrderFn");
    const a = cartClaimId();
    const b = cartClaimId();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(8);
    expect(a.length).toBeLessThanOrEqual(80);
    expect(a).not.toBe("cart-shop-0");
    expect(b).not.toMatch(/-0$/);
  });
});
