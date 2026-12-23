import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { settingsFromJson } from "@/core/tenant/directory";
import { phoneOf, splitQueue, waited } from "./queue";
import { closeStaleTasks, loadTasks, TASKS_KEY } from "./tasks";

const now = new Date("2026-12-23T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString();
const task = (id: string, h: number, reason = "purchase", done = false) => ({
  id,
  at: ago(h),
  reason,
  done,
  userKey: `ig:${id}`,
  text: "",
});

describe("очередь менеджера", () => {
  it("срочные первыми, внутри — кто ждёт дольше; старше трёх суток — отдельно", () => {
    const q = splitQueue(
      [
        task("photo", 10, "photo"),
        task("fresh", 1),
        task("late", 5, "wholesale"),
        task("old", 100),
        task("older", 200),
        task("done", 2, "purchase", true),
      ],
      now,
    );
    expect(q.waiting.map((t) => t.id)).toEqual(["late", "fresh", "photo"]);
    expect(q.stale.map((t) => t.id)).toEqual(["old", "older"]);
  });

  it("сколько ждёт: минуты, часы, дни", () => {
    expect(waited(ago(0), now)).toEqual({ n: 1, unit: "min" });
    expect(waited(ago(0.7), now)).toEqual({ n: 42, unit: "min" });
    expect(waited(ago(47), now)).toEqual({ n: 47, unit: "h" });
    expect(waited(ago(72), now)).toEqual({ n: 3, unit: "d" });
  });

  it("телефон из контакта: 8 и 7 — один номер, ник и короткое число — не телефон", () => {
    expect(phoneOf("8 701 111 22 33 · @nick")).toBe("+77011112233");
    expect(phoneOf("+7 (701) 111-22-33")).toBe("+77011112233");
    expect(phoneOf("7011112233")).toBe("+77011112233");
    expect(phoneOf("+996 555 123 456")).toBe("+996555123456");
    expect(phoneOf("@nick_2024")).toBeNull();
    expect(phoneOf(undefined)).toBeNull();
  });
});

describe("закрыть давние", () => {
  it("закрываются только старше трёх суток, свежие остаются, повтор ничего не меняет", async () => {
    const id = "10000000-0000-0000-0000-000000000009";
    const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
    db.tables.app_settings = [
      {
        bot_id: id,
        key: TASKS_KEY,
        value: JSON.stringify([task("fresh", 1), task("old", 100), task("older", 200)]),
        updated_at: ago(1),
      },
    ];
    const ctx = {
      tenant: {
        id,
        name: "BOVI",
        settings: settingsFromJson({ consultant_pricelist: { enabled: true } }),
        modules: {},
        vertical: "consultant",
      },
      db,
      timezone: "Asia/Almaty",
    } as unknown as TenantContext;
    expect(await closeStaleTasks(ctx, now)).toEqual({ closed: 2 });
    const list = await loadTasks(ctx);
    expect(list.filter((t) => !t.done).map((t) => t.id)).toEqual(["fresh"]);
    expect(list.find((t) => t.id === "old")).toMatchObject({
      doneVia: "manual",
      doneAt: now.toISOString(),
    });
    expect(await closeStaleTasks(ctx, now)).toEqual({ closed: 0 });
  });
});
