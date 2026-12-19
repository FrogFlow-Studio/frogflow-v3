import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import { fakeDb, type FakeDb } from "../../../tests/fake-db";

let db: FakeDb;
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => db }));

const m = await import("./operator-assistant.server");

afterEach(() => setEnvForTests(undefined));

beforeEach(() => {
  setEnvForTests({ ANTHROPIC_API_KEY: "test-key" });
  db = fakeDb({ unique: { operator_settings: [["key"]] } });
  db.tables.operator_settings = [];
});

const spent = () =>
  m.parseDaily(
    db.tables.operator_settings!.find((r) => r.key === m.OPERATOR_DAILY_KEY)?.value as string,
    new Date().toISOString().slice(0, 10),
  ).usd;

describe("дневной предел помощника оператора (Яков 19.12: $5)", () => {
  it("по умолчанию $5, оператор поднимает", async () => {
    expect(await m.operatorLimitUsd()).toBe(5);
    await m.setOperatorLimitUsd(12);
    expect(await m.operatorLimitUsd()).toBe(12);
  });

  it("две вкладки одновременно не проскакивают мимо предела", async () => {
    // Предел $0.2, бронь хода $0.15: из двух одновременных ходов проходит один.
    const a = m.operatorWallet(async () => 0.2);
    const b = m.operatorWallet(async () => 0.2);
    const r = await Promise.all([a.hold(), b.hold()]);
    expect(r.filter((x) => x === "ok")).toHaveLength(1);
    expect(r.filter((x) => x === "short")).toHaveLength(1);
    expect(spent()).toBeCloseTo(0.15);
  });

  it("расчёт меняет бронь на цену хода, сбой модели — бронь назад", async () => {
    const w = m.operatorWallet(async () => 5);
    expect(await w.hold()).toBe("ok");
    await w.settle(0.04);
    expect(spent()).toBeCloseTo(0.04);
    expect(await w.hold()).toBe("ok");
    await w.release();
    expect(spent()).toBeCloseTo(0.04);
  });

  it("выключенное «открывать при входе» — окно само не открывается", async () => {
    await m.setOperatorAutoOpen(false);
    const s = await m.operatorAssistantState();
    expect(s).toMatchObject({ available: true, autoOpen: false, autoOpenSetting: false });
    await m.setOperatorAutoOpen(true);
    expect((await m.operatorAssistantState()).autoOpen).toBe(true);
  });
});
