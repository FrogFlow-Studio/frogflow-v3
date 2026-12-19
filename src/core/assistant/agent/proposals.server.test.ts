import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type FakeDb } from "../../../../tests/fake-db";

let db: FakeDb;
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => db }));

const { claim, propose, PROPOSAL_PREFIX } = await import("./proposals.server");

const NOW = Date.parse("2026-12-19T14:00:00Z");
const P = {
  who: "admin:bot1:anna",
  scope: "admin" as const,
  name: "deleteProductFn",
  data: { id: "p1" },
  kind: "delete" as const,
};

beforeEach(() => {
  db = fakeDb({ unique: { operator_settings: [["key"]] } });
  db.tables.operator_settings = [];
});

describe("предложения помощника под «Да»", () => {
  it("двойное «Да» выполняет предложение один раз", async () => {
    const id = await propose(P, NOW);
    const [a, b] = await Promise.all([claim(id, P.who, NOW), claim(id, P.who, NOW)]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(db.tables.operator_settings).toHaveLength(0);
  });

  it("чужое «Да» не принимается и предложение не снимает", async () => {
    const id = await propose(P, NOW);
    expect(await claim(id, "admin:bot2:anna", NOW)).toEqual({ ok: false, reason: "foreign" });
    expect((await claim(id, P.who, NOW)).ok).toBe(true);
  });

  it("через 10 минут — устарело; просроченные чистятся при следующем предложении", async () => {
    const id = await propose(P, NOW);
    expect(await claim(id, P.who, NOW + 11 * 60_000)).toEqual({ ok: false, reason: "expired" });
    const old = await propose(P, NOW);
    await propose(P, NOW + 11 * 60_000);
    const keys = db.tables.operator_settings!.map((r) => String(r.key));
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toBe(`${PROPOSAL_PREFIX}${old}`);
  });

  it("в браузер уходит только ключ: что выполнить, хранит сервер", async () => {
    const id = await propose(P, NOW);
    expect(id).not.toContain("deleteProductFn");
    expect(await claim("подделка", P.who, NOW)).toEqual({ ok: false, reason: "gone" });
  });
});
