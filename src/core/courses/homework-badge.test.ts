import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { hwKey, withSubmission } from "./homework";
import { waitingHomeworkCount } from "./homework-badge";

let n = 0;
const id = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, "0")}`;

function ctxOf() {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings = [];
  const ctx = {
    tenant: { id: `30000000-0000-4000-8000-${String(++n).padStart(12, "0")}` },
    db,
  } as unknown as TenantContext;
  return { ctx, db };
}

function row(lesson: string, status: "submitted" | "accepted", at: string) {
  const hw = withSubmission(
    null,
    {
      orderItemId: id(1),
      lessonId: lesson,
      productId: id(2),
      course: "К",
      lessonNo: 1,
      lessonTitle: "У",
      student: "М",
      text: "ответ",
      files: [],
    },
    new Date(at),
  );
  hw.status = status;
  return {
    key: hwKey(id(1), lesson),
    value: JSON.stringify(hw),
    updated_at: at,
  };
}

describe("бейдж домашних заданий", () => {
  it("нет работ — 0; на проверке считаются, принятые нет", async () => {
    const { ctx, db } = ctxOf();
    expect(await waitingHomeworkCount(ctx)).toBe(0);
    db.tables.app_settings = [
      row(id(3), "submitted", "2026-10-01T08:00:00.000Z"),
      row(id(4), "accepted", "2026-10-01T09:00:00.000Z"),
    ];
    expect(await waitingHomeworkCount(ctx)).toBe(1);
  });

  it("пока отметка времени та же, тексты работ заново не читаются", async () => {
    const { ctx, db } = ctxOf();
    db.tables.app_settings = [row(id(3), "submitted", "2026-10-01T08:00:00.000Z")];
    const now = Date.now();
    expect(await waitingHomeworkCount(ctx, now)).toBe(1);
    // Подменяем статус, не трогая updated_at: шапка видит прежний счёт.
    const saved = db.tables.app_settings[0]!;
    const parsed = JSON.parse(String(saved.value)) as { status: string };
    parsed.status = "accepted";
    saved.value = JSON.stringify(parsed);
    expect(await waitingHomeworkCount(ctx, now + 1000)).toBe(1);
    saved.updated_at = new Date(now + 5000).toISOString();
    expect(await waitingHomeworkCount(ctx, now + 6000)).toBe(0);
  });

  it("память не дольше двух минут", async () => {
    const { ctx, db } = ctxOf();
    db.tables.app_settings = [row(id(3), "submitted", "2026-10-01T08:00:00.000Z")];
    const now = Date.now();
    expect(await waitingHomeworkCount(ctx, now)).toBe(1);
    const saved = db.tables.app_settings[0]!;
    const parsed = JSON.parse(String(saved.value)) as { status: string };
    parsed.status = "accepted";
    saved.value = JSON.stringify(parsed);
    expect(await waitingHomeworkCount(ctx, now + 3 * 60_000)).toBe(0);
  });

  it("сбой чтения — ошибка, а не «0»", async () => {
    const { ctx } = ctxOf();
    const broken = {
      ...ctx,
      db: {
        from: () => ({
          select: () => ({
            like: () => ({
              order: () => ({
                limit: async () => ({ data: null, error: { message: "boom" } }),
              }),
            }),
          }),
        }),
      },
    } as unknown as TenantContext;
    await expect(waitingHomeworkCount(broken)).rejects.toThrow();
  });
});
