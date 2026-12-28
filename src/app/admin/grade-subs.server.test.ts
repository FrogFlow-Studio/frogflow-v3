import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { CONFIG_KEY, readConfig, readWeekMaterials } from "@/core/grade-subs/store.server";

/** Telegram продавца: запись отправленного; 999 — заблокировал бота, 998 — обрыв. */
const sentTg: Array<Record<string, unknown>> = [];
vi.mock("@/channels/telegram/notify", () => ({
  adminTelegramApi: (ctx: { tenant: { telegramTokenEnc?: string } }) =>
    ctx.tenant.telegramTokenEnc
      ? {
          call: async (_m: string, p: Record<string, unknown>) => {
            sentTg.push(p);
            if (p.chat_id === 999)
              return {
                ok: false,
                error_code: 403,
                description: "Forbidden: bot was blocked by the user",
              };
            if (p.chat_id === 998) return { ok: false, description: "fetch failed" };
            return { ok: true, result: {} };
          },
        }
      : null,
}));

const {
  createGradeProducts,
  fixGradeLinks,
  gradeBroadcast,
  gradeSubsPage,
  grantGradeWeeks,
  moveGradeItem,
  revokeGradeGrant,
  saveGradeConfig,
  saveGradeWeek,
} = await import("./grade-subs.server");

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

function shop(on = true, bot: string | null = null) {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings = [];
  db.tables.zernio_logs = [];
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
    tenant: {
      id: T,
      telegramTokenEnc: bot ? "enc" : null,
      modules: {},
      settings: {
        ...(on ? { grade_subs: true } : {}),
        ...(bot ? { telegram: { username: bot } } : {}),
      },
    },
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
        paidWeeks: 4,
        blocked: null,
        history: [
          {
            kind: "order",
            itemId: "i1",
            orderId: 1,
            period: "month",
            at: Date.parse("2027-01-19T06:00:00Z"),
            weeks: 4,
            movedFrom: null,
            reason: "",
          },
        ],
      },
    ]);
    expect(page.stats).toEqual([{ classId: "c1", active: 1, ending: 0, ended: 0, blocked: 0 }]);
  });

  const WED2 = Date.parse("2027-01-20T08:00:00Z");
  const withConfig = (bot: string | null = null) => {
    const r = shop(true, bot);
    r.db.tables.app_settings = [
      {
        bot_id: T,
        key: CONFIG_KEY,
        value: JSON.stringify({
          ...CONFIG,
          classes: [
            ...CONFIG.classes,
            { id: "c2", title: "2 класс", open: true, subjects: [], products: {} },
          ],
        }),
      },
    ];
    return r;
  };
  const events = (db: ReturnType<typeof shop>["db"]) =>
    (db.tables.zernio_logs as Array<{ event_type: string; payload: Record<string, unknown> }>).map(
      (e) => [e.event_type, e.payload.reason, e.payload.actor],
    );

  it("выдача недель: продолжает срок, в истории подписчика и заказа с причиной; отмена убирает", async () => {
    const { ctx, db } = withConfig();
    await expect(
      grantGradeWeeks(
        ctx,
        { telegramId: 501, classId: "c1", weeks: 2, reason: "  " },
        "admin:a",
        WED2,
      ),
    ).rejects.toThrow("причину");
    const { grantId } = await grantGradeWeeks(
      ctx,
      { telegramId: 501, classId: "c1", weeks: 2, reason: "болел ребёнок" },
      "admin:anastasia",
      WED2,
    );
    let page = await gradeSubsPage(ctx, WED2);
    const sub = page.subscribers.find((x) => x.telegramId === 501)!;
    // Месяц дал 2–5, выдача — 7 и 8 (6 — каникулы).
    expect(sub.paidWeeks).toBe(6);
    expect(sub.until).toBe(page.weeks.find((w) => w.key === "q3:9")!.startsAt);
    expect(sub.history.at(-1)).toMatchObject({
      kind: "grant",
      weeks: 2,
      reason: "болел ребёнок",
      by: "anastasia",
    });
    expect(events(db)).toEqual([["order.grade_weeks", "болел ребёнок", "admin:anastasia"]]);

    await revokeGradeGrant(
      ctx,
      { telegramId: 501, grantId, reason: "ошиблась" },
      "admin:anastasia",
    );
    page = await gradeSubsPage(ctx, WED2);
    expect(page.subscribers.find((x) => x.telegramId === 501)!.paidWeeks).toBe(4);
    await expect(
      revokeGradeGrant(ctx, { telegramId: 501, grantId, reason: "ещё раз" }, "admin:a"),
    ).rejects.toThrow("уже отменена");
  });

  it("подарок тому, кто ничего не покупал: подписчик появляется, события заказа нет", async () => {
    const { ctx, db } = withConfig();
    await grantGradeWeeks(
      ctx,
      { telegramId: 777, classId: "c2", weeks: 1, reason: "пробная неделя" },
      "admin:a",
      WED2,
    );
    const page = await gradeSubsPage(ctx, WED2);
    expect(page.subscribers.find((x) => x.telegramId === 777)).toMatchObject({
      classId: "c2",
      paidWeeks: 1,
    });
    expect(events(db)).toEqual([]);
  });

  it("перенос в другой класс: недели уходят в новый класс, событие в заказе", async () => {
    const { ctx, db } = withConfig();
    await moveGradeItem(
      ctx,
      { telegramId: 501, itemId: "i1", to: "c2", reason: "купили не тот класс" },
      "admin:a",
      WED2,
    );
    const page = await gradeSubsPage(ctx, WED2);
    const subs = page.subscribers.filter((x) => x.telegramId === 501);
    expect(subs.map((x) => [x.classId, x.paidWeeks])).toEqual([["c2", 4]]);
    expect(subs[0]!.history[0]).toMatchObject({ movedFrom: "c1", reason: "купили не тот класс" });
    expect(events(db)).toEqual([["order.grade_moved", "купили не тот класс", "admin:a"]]);
  });

  it("товары класса одной кнопкой: только с подключённым ботом, ссылка ведёт в класс", async () => {
    const off = withConfig();
    await expect(
      createGradeProducts(off.ctx, { classId: "c2", prices: { week: 2500 } }),
    ).rejects.toThrow("подключите бота");
    const { ctx, db } = withConfig("aat_subs_bot");
    const cfg = await createGradeProducts(ctx, {
      classId: "c2",
      prices: { week: 2500, month: 8000, quarter: 18000 },
    });
    const made = (db.tables.products as Array<Record<string, unknown>>).filter((p) =>
      String(p.name).startsWith("2 класс"),
    );
    expect(made.map((p) => [p.name, p.price, p.file_url, p.fulfillment_kind])).toEqual([
      ["2 класс — неделя", 2500, "https://t.me/aat_subs_bot?start=gs_c2", "digital"],
      ["2 класс — месяц", 8000, "https://t.me/aat_subs_bot?start=gs_c2", "digital"],
      ["2 класс — четверть", 18000, "https://t.me/aat_subs_bot?start=gs_c2", "digital"],
    ]);
    expect(cfg.classes[1]!.products).toEqual({
      week: made[0]!.id,
      month: made[1]!.id,
      quarter: made[2]!.id,
    });
  });

  it("товары без ссылки на бота видны в подсказке запуска и чинятся одной кнопкой", async () => {
    const { ctx } = withConfig("aat_subs_bot");
    let page = await gradeSubsPage(ctx, WED2);
    expect(page.setup).toMatchObject({ tokenOk: true, bot: "aat_subs_bot", badLinks: P });
    expect(await fixGradeLinks(ctx)).toEqual({ fixed: 2 });
    page = await gradeSubsPage(ctx, WED2);
    expect(page.setup.badLinks).toEqual([]);
    expect(page.products.find((p) => p.id === P[0])!.fileUrl).toBe(
      "https://t.me/aat_subs_bot?start=gs_c1",
    );
  });

  it("без способа оплаты подсказка запуска просит его добавить; выключенный не считается", async () => {
    const { ctx, db } = withConfig("aat_subs_bot");
    db.tables.payment_methods = [];
    expect((await gradeSubsPage(ctx, WED2)).setup.payOk).toBe(false);
    db.tables.payment_methods = [{ id: "pm1", bot_id: T, country_code: "KZ", is_active: false }];
    expect((await gradeSubsPage(ctx, WED2)).setup.payOk).toBe(false);
    db.tables.payment_methods = [{ id: "pm1", bot_id: T, country_code: "KZ", is_active: true }];
    expect((await gradeSubsPage(ctx, WED2)).setup.payOk).toBe(true);
  });

  it("сообщение подписчикам: каждому один раз, заблокировавший отмечен и дальше пропускается", async () => {
    const { ctx, db } = withConfig("aat_subs_bot");
    sentTg.length = 0;
    for (const tg of [998, 999])
      await grantGradeWeeks(
        ctx,
        { telegramId: tg, classId: "c1", weeks: 1, reason: "тест" },
        "admin:a",
        WED2,
      );
    const msg = {
      id: "bc000001",
      classId: "c1",
      audience: "active" as const,
      text: "Завтра <вебинар>",
    };
    const first = await gradeBroadcast(ctx, msg, WED2);
    expect(first).toEqual({ total: 3, sent: 1, failed: 1, blocked: 1, left: 0 });
    const toBuyer = sentTg.find((p) => p.chat_id === 501)!;
    expect(toBuyer.text).toBe("<b>1 класс</b>\n\nЗавтра &lt;вебинар&gt;");
    // Повтор того же сообщения: никому второй раз (и обрыв не повторяем — могло дойти).
    const again = await gradeBroadcast(ctx, msg, WED2);
    expect(again).toEqual({ total: 2, sent: 0, failed: 0, blocked: 0, left: 0 });
    expect(sentTg.filter((p) => p.chat_id === 501)).toHaveLength(1);
    const page = await gradeSubsPage(ctx, WED2);
    expect(page.subscribers.find((x) => x.telegramId === 999)!.blocked).toBeTruthy();
    expect(page.stats[0]!.blocked).toBe(1);
    void db;
  });
});
