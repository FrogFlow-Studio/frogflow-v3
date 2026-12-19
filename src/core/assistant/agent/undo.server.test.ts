import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type FakeDb } from "../../../../tests/fake-db";

let db: FakeDb;
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => db }));

const { claimUndo, listUndo, recordUndo } = await import("./undo.server");

const NOW = Date.parse("2026-12-19T14:00:00Z");
const DAY = 24 * 3600_000;
const A = "admin:bot1:anna";
const point = (who = A) => ({
  who,
  scope: "admin" as const,
  label: "about · saveStoreAboutFn",
  call: { name: "saveStoreAboutFn", data: { description: "было" } },
});

beforeEach(() => {
  db = fakeDb({ unique: { operator_settings: [["key"]] } });
  db.tables.operator_settings = [];
});

describe("откат помощника за 7 дней", () => {
  it("двойное «Отменить» откатывает один раз", async () => {
    const id = await recordUndo(point(), NOW);
    const r = await Promise.all([claimUndo(id, A, NOW), claimUndo(id, A, NOW)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
  });

  it("список — только свои и только за 7 дней; чужой откат не проходит", async () => {
    const mine = await recordUndo(point(), NOW);
    const other = await recordUndo(point("admin:bot2:ivan"), NOW);
    expect((await listUndo(A, NOW + DAY)).map((x) => x.id)).toEqual([mine]);
    expect(await listUndo(A, NOW + 8 * DAY)).toEqual([]);
    expect(await claimUndo(other, A, NOW)).toEqual({ ok: false, reason: "gone" });
    expect(await claimUndo(mine, A, NOW + 8 * DAY)).toEqual({ ok: false, reason: "expired" });
  });

  it("просроченные удаляются при следующей записи этого человека", async () => {
    await recordUndo(point(), NOW);
    await recordUndo(point(), NOW + 8 * DAY);
    expect(db.tables.operator_settings).toHaveLength(1);
  });
});

describe("журнал помощника", () => {
  it("строка без отката видна в журнале, но «Отменить» её не забирает", async () => {
    const id = await recordUndo(
      { ...point(), name: "orderActionFn", call: null, ask: "подтверди 152" },
      NOW,
    );
    expect(await listUndo(A, NOW)).toEqual([
      expect.objectContaining({ id, name: "orderActionFn", undoable: false, ask: "подтверди 152" }),
    ]);
    expect(await claimUndo(id, A, NOW)).toEqual({ ok: false, reason: "no_undo" });
    expect(await listUndo(A, NOW)).toHaveLength(1);
  });
});
