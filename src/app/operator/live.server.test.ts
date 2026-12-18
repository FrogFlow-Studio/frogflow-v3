import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";

const db = fakeDb();
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => db }));
const { operatorStamp } = await import("./live.server");
const { operatorPageIsLive, operatorStampKey, supportLiveKey } = await import("./live");

describe("живые входящие оператора", () => {
  it("число и время последней заявки, лида и открытого обращения", async () => {
    db.tables.module_requests = [
      { id: "r1", status: "pending", requested_at: "2026-12-18T09:00:00.000Z" },
      { id: "r2", status: "pending", requested_at: "2026-12-18T10:00:00.000Z" },
      { id: "r3", status: "enabled", requested_at: "2026-12-18T11:00:00.000Z" },
    ];
    db.tables.sales_leads = [{ id: "l1", updated_at: "2026-12-18T08:00:00.000Z" }];
    db.tables.platform_threads = [
      { id: "t1", status: "new", last_message_at: "2026-12-18T07:00:00.000Z" },
      { id: "t2", status: "resolved", last_message_at: "2026-12-18T12:00:00.000Z" },
    ];
    const s = await operatorStamp();
    expect(s).toEqual({
      pendingRequests: 2,
      requestsLatest: "2026-12-18T10:00:00.000Z",
      leads: 1,
      leadsLatest: "2026-12-18T08:00:00.000Z",
      supportOpen: 1,
      supportLatest: "2026-12-18T07:00:00.000Z",
    });
    const before = operatorStampKey(s);
    db.tables.sales_leads.push({ id: "l2", updated_at: "2026-12-18T13:00:00.000Z" });
    expect(operatorStampKey(await operatorStamp())).not.toBe(before);
  });

  it("пусто — нули, а не сбой", async () => {
    db.tables.module_requests = [];
    db.tables.sales_leads = [];
    db.tables.platform_threads = [];
    expect(await operatorStamp()).toMatchObject({
      pendingRequests: 0,
      requestsLatest: null,
      supportOpen: 0,
    });
  });

  it("перечитываются обзор, заявки и лиды, а не карточка клиента", () => {
    for (const p of ["/operator", "/operator/", "/operator/requests", "/operator/leads"])
      expect(operatorPageIsLive(p)).toBe(true);
    for (const p of ["/operator/clients/abc", "/operator/support", "/operator/leads/x"])
      expect(operatorPageIsLive(p)).toBe(false);
  });

  it("ящик поддержки смотрит только на обращения, не на заявку и лид", () => {
    const s = {
      pendingRequests: 1,
      requestsLatest: "2026-12-18T10:00:00.000Z",
      leads: 2,
      leadsLatest: "2026-12-18T08:00:00.000Z",
      supportOpen: 1,
      supportLatest: "2026-12-18T07:00:00.000Z",
    };
    const key = supportLiveKey(s);
    expect(supportLiveKey({ ...s, leadsLatest: "2026-12-18T13:00:00.000Z", leads: 3 })).toBe(key);
    expect(supportLiveKey({ ...s, requestsLatest: "2026-12-18T14:00:00.000Z" })).toBe(key);
    expect(supportLiveKey({ ...s, supportLatest: "2026-12-18T07:00:01.000Z" })).not.toBe(key);
    expect(supportLiveKey({ ...s, supportOpen: 0, supportLatest: null })).not.toBe(key);
  });
});
