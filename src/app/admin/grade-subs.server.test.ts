import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { CONFIG_KEY, readConfig, readWeekMaterials } from "@/core/grade-subs/store.server";
import { gradeSubsPage, saveGradeConfig, saveGradeWeek } from "./grade-subs.server";

/** «Классы и недели» в админке: настройка, файлы недели и подписчики — по записям в базе. */
const T = "11111111-2222-3333-4444-555555555555";
const P = ["aaaaaaaa-bbbb-4ccc-8ddd-000000000001", "aaaaaaaa-bbbb-4ccc-8ddd-000000000002"];
const FILE = `${T}/0123456789abcdef01234567.pdf`;

const CONFIG = {
  openTime: "08:00",
  quarters: [{ id: "q3", title: "3 четверть", start: "2027-01-11", weeks: 10, holidays: [6] }],
  classes: [
    {
      id: "c1",
      title: "1 класс",
      open: true,
      subjects: [{ id: "math", title: "Математика" }],
      products: { week: P[0], month: P[1] },
    },
  ],
};

function shop(on = true) {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings = [];
  db.tables.products = [
    {
      id: P[0],
      bot_id: T,
      name: "1 класс · неделя",
      price: 2000,
      currency: "KZT",
      fulfillment_kind: "digital",
    },
    {
      id: P[1],
      bot_id: T,
      name: "1 класс · месяц",
      price: 7000,
      currency: "KZT",
      fulfillment_kind: "digital",
    },
    {
      id: "bbbbbbbb-bbbb-4ccc-8ddd-000000000009",
      bot_id: T,
      name: "Торт",
      price: 1,
      currency: "KZT",
      fulfillment_kind: "delivery",
    },
  ];
  db.tables.orders = [
    { id: 1, bot_id: T, status: "delivered", telegram_id: 501, created_at: "2027-01-19T06:00:00Z" },
    {
      id: 2,
      bot_id: T,
      status: "awaiting_confirmation",
      telegram_id: 502,
      created_at: "2027-01-19T06:00:00Z",
    },
  ];
  db.tables.order_items = [
    { id: "i1", bot_id: T, order_id: 1, product_id: P[1] },
    { id: "i2", bot_id: T, order_id: 2, product_id: P[0] },
  ];
  db.tables.bot_users = [
    {
      bot_id: T,
      user_key: "tg:501",
      telegram_id: 501,
      first_name: "Айгерим",
      last_name: null,
      username: "aigerim",
    },
  ];
  const ctx = {
    tenant: { id: T, settings: on ? { grade_subs: true } : {} },
    db,
    timezone: "Asia/Almaty",
  } as unknown as TenantContext;
  return { ctx, db };
}

describe("админка «Классы и недели»", () => {
  it("без флажка модуля — отказ", async () => {
    const { ctx } = shop(false);
    await expect(gradeSubsPage(ctx)).rejects.toThrow("не подключены");
  });

  it("настройка сохраняется и читается обратно", async () => {
    const { ctx } = shop();
    await saveGradeConfig(ctx, CONFIG);
    const cfg = await readConfig(ctx);
    expect(cfg.classes[0]!.products).toEqual({ week: P[0], month: P[1] });
    expect(cfg.quarters[0]!.holidays).toEqual([6]);
  });

  it("товар не цифровой или один товар на два срока — не сохраняется", async () => {
    const { ctx, db } = shop();
    const torte = {
      ...CONFIG,
      classes: [
        { ...CONFIG.classes[0]!, products: { week: "bbbbbbbb-bbbb-4ccc-8ddd-000000000009" } },
      ],
    };
    await expect(saveGradeConfig(ctx, torte)).rejects.toThrow("не найден");
    const twice = {
      ...CONFIG,
      classes: [{ ...CONFIG.classes[0]!, products: { week: P[0], month: P[0] } }],
    };
    await expect(saveGradeConfig(ctx, twice)).rejects.toThrow("дважды");
    expect((db.tables.app_settings as unknown[]).length).toBe(0);
  });

  it("класс без названия не теряется молча", async () => {
    const { ctx } = shop();
    const bad = {
      ...CONFIG,
      classes: [...CONFIG.classes, { id: "c2", title: "", subjects: [], products: {}, open: true }],
    };
    await expect(saveGradeConfig(ctx, bad)).rejects.toThrow("нужно название");
  });

  it("файлы недели: свой файл сохраняется, чужой ключ и неизвестная неделя — отказ", async () => {
    const { ctx, db } = shop();
    db.tables.app_settings = [{ bot_id: T, key: CONFIG_KEY, value: JSON.stringify(CONFIG) }];
    const at = { classId: "c1", subjectId: "math", weekKey: "q3:2" };
    await saveGradeWeek(ctx, {
      ...at,
      files: [{ path: FILE, name: "Сложение.pdf", size: 10 }],
      links: [{ title: "Разбор", url: "https://youtu.be/x" }],
    });
    const m = await readWeekMaterials(ctx, "c1", "math", "q3:2");
    expect(m.files.map((f) => f.name)).toEqual(["Сложение.pdf"]);
    expect(m.links.map((l) => l.url)).toEqual(["https://youtu.be/x"]);

    await expect(
      saveGradeWeek(ctx, {
        ...at,
        files: [{ path: "other/0123456789abcdef01234567.pdf", name: "x", size: 1 }],
        links: [],
      }),
    ).rejects.toThrow("Файл не найден");
    await expect(
      saveGradeWeek(ctx, { ...at, weekKey: "q3:40", files: [], links: [] }),
    ).rejects.toThrow("уже нет");
  });

  it("страница: цифровые товары, заполненность клеток и подписчики только с оплатой", async () => {
    const { ctx, db } = shop();
    db.tables.app_settings = [{ bot_id: T, key: CONFIG_KEY, value: JSON.stringify(CONFIG) }];
    await saveGradeWeek(ctx, {
      classId: "c1",
      subjectId: "math",
      weekKey: "q3:2",
      files: [{ path: FILE, name: "a.pdf", size: 1 }],
      links: [],
    });
    const page = await gradeSubsPage(ctx, Date.parse("2027-01-20T08:00:00Z"));
    expect(page.products.map((p) => p.name)).toEqual(["1 класс · месяц", "1 класс · неделя"]);
    expect(page.counts).toEqual({ "c1:math:q3:2": 1 });
    // Месяц, купленный в неделю 2: недели 2, 3, 4, 5 → доступ до начала недели 7 (6 — каникулы).
    expect(page.subscribers).toEqual([
      {
        telegramId: 501,
        name: "Айгерим",
        username: "aigerim",
        classId: "c1",
        until: page.weeks.find((w) => w.key === "q3:7")!.startsAt,
      },
    ]);
  });
});
