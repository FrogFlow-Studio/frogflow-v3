import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { vipPendingStamp } from "./subscription-queries";

describe("метка VIP «ждёт оплаты»", () => {
  it("только pending_payment: чек двигает время, оплаченная подписка в метку не входит", async () => {
    const db = fakeDb();
    db.tables.vip_subscriptions = [
      { id: "a", status: "active", updated_at: "2026-12-18T12:00:00.000Z" },
      { id: "b", status: "pending_payment", updated_at: "2026-12-18T09:00:00.000Z" },
      { id: "c", status: "pending_payment", updated_at: "2026-12-18T10:00:00.000Z" },
    ];
    const ctx = { db } as unknown as TenantContext;
    expect(await vipPendingStamp(ctx)).toEqual({
      latest: "2026-12-18T10:00:00.000Z",
      count: 2,
    });
    db.tables.vip_subscriptions[2]!.updated_at = "2026-12-18T10:05:00.000Z";
    expect((await vipPendingStamp(ctx)).latest).toBe("2026-12-18T10:05:00.000Z");
    db.tables.vip_subscriptions[2]!.status = "active";
    expect(await vipPendingStamp(ctx)).toEqual({
      latest: "2026-12-18T09:00:00.000Z",
      count: 1,
    });
  });
});
