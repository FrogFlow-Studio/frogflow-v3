import { describe, expect, it } from "vitest";
import { dialogStamp, threadNeedsReload } from "./dialog-stamp";

describe("отпечаток открытого диалога", () => {
  const item = { telegram_id: 7, last_message_at: "2026-12-18T10:00:00.000Z" };

  it("без открытого диалога ленту не читаем", () => {
    expect(dialogStamp(item, null)).toBe("");
    expect(threadNeedsReload("", "")).toBe(false);
  });

  it("то же время последней реплики — ленту не читаем снова", () => {
    const stamp = dialogStamp(item, 7);
    expect(threadNeedsReload("", stamp)).toBe(true);
    expect(threadNeedsReload(stamp, stamp)).toBe(false);
  });

  it("новая реплика двигает отпечаток", () => {
    const prev = dialogStamp(item, 7);
    const next = dialogStamp({ ...item, last_message_at: "2026-12-18T10:00:05.000Z" }, 7);
    expect(threadNeedsReload(prev, next)).toBe(true);
  });

  it("нет строки состояния — читаем один раз", () => {
    const stamp = dialogStamp(null, 7);
    expect(stamp).toBe("missing:7");
    expect(threadNeedsReload("", stamp)).toBe(true);
    expect(threadNeedsReload(stamp, stamp)).toBe(false);
  });
});
