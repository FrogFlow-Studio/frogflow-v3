import { describe, expect, it } from "vitest";
import { readRowStamp, rowStampKey } from "./row-stamp";

describe("отпечаток списка", () => {
  it("последнее время и число; пусто — null и 0", async () => {
    const s = await readRowStamp(
      Promise.resolve({ data: [{ updated_at: "2026-12-18T10:00:00.000Z" }], error: null }),
      Promise.resolve({ count: 4, error: null }),
      "тест",
    );
    expect(s).toEqual({ latest: "2026-12-18T10:00:00.000Z", count: 4 });
    expect(rowStampKey(s)).toBe("4:2026-12-18T10:00:00.000Z");
    const empty = await readRowStamp(
      Promise.resolve({ data: [], error: null }),
      Promise.resolve({ count: 0, error: null }),
      "тест",
    );
    expect(empty).toEqual({ latest: null, count: 0 });
    expect(rowStampKey(empty)).toBe("0:");
  });

  it("сбой чтения — ошибка, а не пустой отпечаток", async () => {
    await expect(
      readRowStamp(
        Promise.resolve({ data: null, error: { message: "timeout" } }),
        Promise.resolve({ count: 0, error: null }),
        "тест",
      ),
    ).rejects.toThrow(/timeout/);
  });
});
