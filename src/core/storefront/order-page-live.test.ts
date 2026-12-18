import { describe, expect, it } from "vitest";
import { orderStatusWaits } from "./order-page-live";

describe("страница заказа сама перечитывается, пока статус ждёт", () => {
  it("ждёт оплату или проверку чека", () => {
    expect(orderStatusWaits("awaiting_payment")).toBe(true);
    expect(orderStatusWaits("awaiting_confirmation")).toBe(true);
  });

  it("оплаченный и выданный заказ больше не спрашивает", () => {
    for (const s of ["paid", "accepted", "delivered", "rejected", "cancelled", "refunded"])
      expect(orderStatusWaits(s)).toBe(false);
  });
});
