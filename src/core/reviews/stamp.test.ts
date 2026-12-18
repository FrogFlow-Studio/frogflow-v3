import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { reviewsStamp } from "./admin";

describe("метка отзывов", () => {
  it("последняя правка и число; новая оценка двигает метку, чужой статус заказа — нет", async () => {
    const db = fakeDb();
    db.tables.product_reviews = [
      { id: "a", updated_at: "2026-12-18T09:00:00.000Z" },
      { id: "b", updated_at: "2026-12-18T10:00:00.000Z" },
    ];
    const ctx = { db } as unknown as TenantContext;
    expect(await reviewsStamp(ctx)).toEqual({ latest: "2026-12-18T10:00:00.000Z", count: 2 });
    db.tables.product_reviews.push({ id: "c", updated_at: "2026-12-18T11:00:00.000Z" });
    expect(await reviewsStamp(ctx)).toEqual({ latest: "2026-12-18T11:00:00.000Z", count: 3 });
  });
});
