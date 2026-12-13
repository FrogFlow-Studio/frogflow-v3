import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { parseCourse, type Course } from "@/core/courses/course";
import { fakeDb } from "../../../tests/fake-db";
import { buyerLessons, completeFromChat } from "../channels/lessons-chat";
import { addLesson, saveProduct, touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { planCourseCarry } from "./course-carry";
import { readV3Courses } from "./read-v3.server";
import { applyShopCarry, planShopCarry, type ShopSnapshot } from "./shop-carry";

/**
 * Курс с вечным доступом и перенос уроков v3 (разбор 17.10, миграция 117, решение
 * Якова 12.12): уроки у товара-файла, бессрочный доступ, перенос уроков, потоков и
 * пройденных уроков без задвоений.
 */

const A = "17101710-0000-4000-8000-000000000117";
const COURSE = "17101710-0000-4000-8000-00000000c001";
const TARIFF = "17101710-0000-4000-8000-00000000c002";
const L1 = "17101710-0000-4000-8000-0000000001a1";
const L2 = "17101710-0000-4000-8000-0000000001a2";
const L3 = "17101710-0000-4000-8000-0000000001a3";
const L9 = "17101710-0000-4000-8000-0000000001a9";
const C1 = "17101710-0000-4000-8000-0000000001c1";
const LV = "17101710-0000-4000-8000-0000000001e1";

let pg: PGlite;
const svc = () => pgliteV4(pg);
const tenant = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

const v3Course: Course = parseCourse(
  JSON.stringify({
    schedule: { mode: "drip", everyDays: 3 },
    lessons: [
      {
        id: L1,
        title: "Знакомство",
        text: "Привет",
        files: [],
        link: "https://video.example/1",
        videos: ["https://video.example/1b"],
      },
      {
        id: L2,
        title: "Практика",
        text: "Сделайте упражнение",
        files: [{ path: "t/x.pdf", name: "x.pdf" }],
        link: null,
        homework: "Пришлите фото",
      },
      {
        id: L3,
        title: "Итог",
        text: "",
        files: [],
        link: null,
        quiz: {
          questions: [{ text: "Сколько дней курс?", options: ["3", "7"], correct: [1] }],
          pass: 100,
          maxAttempts: 3,
        },
      },
    ],
    cohorts: [
      {
        id: C1,
        title: "Январь",
        start: "2027-01-10T10:00",
        enrollUntil: "2027-01-09",
        lives: [{ id: LV, title: "Разбор", at: "2027-01-12T19:00", link: "https://zoom.us/j/1" }],
      },
    ],
    tariffs: { [TARIFF]: { homework: false, channel: false, accessDays: 90 } },
    channel: "@school_channel",
  }),
);

async function grant(productId: string, item: string, buyer: string) {
  await pg.query(
    `insert into v4.access (id, bot_id, buyer_id, product_id, kind, source, created_by)
     values (md5('v4access:item:' || $4)::uuid, $1, $2, $3, 'file', 'migration', 'test')`,
    [A, buyer, productId, item],
  );
}

describe("курс с вечным доступом (17.10)", () => {
  it("урок у товара-файла: ученик видит его в боте без срока и отмечает пройденным", async () => {
    const p = await saveProduct(svc(), {
      botId: A,
      title: "Курс навсегда",
      kind: "file",
      priceMinor: 9_000,
      description: "курс",
    });
    if (!p.ok) throw new Error(p.code);
    const lesson = await addLesson(tenant(), {
      botId: A,
      productId: p.value,
      title: "Первый",
      position: 1,
    });
    expect(lesson.ok).toBe(true);
    if (!lesson.ok) return;
    const buyer = await touchBuyer(svc(), {
      botId: A,
      channel: "telegram",
      externalId: "forever-1",
      country: "KZ",
    });
    await pg.query(
      `insert into v4.access (bot_id, buyer_id, product_id, kind, source, created_by)
       values ($1, $2, $3, 'file', 'manual', 'test')`,
      [A, buyer, p.value],
    );
    const later = new Date(Date.now() + 5 * 365 * 86_400_000);
    const seen = await buyerLessons(tenant(), A, buyer, later);
    expect(seen.map((l) => [l.title, l.open])).toEqual([["Первый", true]]);
    expect(
      await completeFromChat(tenant(), { botId: A, buyerId: buyer, lessonId: lesson.value }),
    ).toBe("ok");
    const left = await pg.query<{ n: number }>(
      "select count(*)::int as n from v4.access where buyer_id = $1 and ends_at is not null",
      [buyer],
    );
    expect(left.rows[0]!.n).toBe(0);
  });

  it("у вещи уроков нет", async () => {
    const p = await saveProduct(svc(), {
      botId: A,
      title: "Кружка",
      kind: "file",
      priceMinor: 3_000,
      description: "вещь",
      physical: true,
    });
    if (!p.ok) throw new Error(p.code);
    const lesson = await addLesson(tenant(), {
      botId: A,
      productId: p.value,
      title: "Урок",
      position: 1,
    });
    expect(lesson.ok).toBe(false);
  });
});

describe("перенос курса v3 (17.10)", () => {
  it("план: дни открытия, видео в тексте, остальное — в «проверить»", () => {
    const plan = planCourseCarry(
      COURSE,
      "Школа",
      v3Course,
      [
        { item: "501", done: [L1, L9] },
        { item: "502", done: [L9] },
      ],
      "Asia/Tashkent",
    );
    expect(plan.lessons.map((l) => [l.key, l.open_day, l.link])).toEqual([
      [L1, null, "https://video.example/1"],
      [L2, 3, null],
      [L3, 6, null],
    ]);
    expect(plan.lessons[0]!.body).toBe("Привет\n\nhttps://video.example/1b");
    expect(plan.lessons[2]!.body).toBeNull();
    expect(plan.streams).toEqual([
      {
        key: C1,
        title: "Январь",
        starts_at: "2027-01-10T05:00:00.000Z",
        enroll_until: "2027-01-09T18:59:59.999Z",
      },
    ]);
    // Неизвестный урок и прохождение без известных уроков не переносятся.
    expect(plan.done).toEqual([{ item: "501", lessons: [L1] }]);
    // Тест урока переносится (156), в «проверить» его нет.
    expect(plan.quizzes.map((q) => [q.key, q.quiz.questions.length, q.quiz.maxAttempts])).toEqual([
      [L3, 1, 3],
    ]);
    expect(plan.left.some((l) => l.includes("тест"))).toBe(false);
    // Эфиры потока переносятся (157) — к потоку, время в поясе магазина.
    expect(plan.lives).toEqual([
      {
        id: LV,
        stream: C1,
        title: "Разбор",
        starts_at: "2027-01-12T14:00:00.000Z",
        duration_min: null,
        link: "https://zoom.us/j/1",
        recording: null,
      },
    ]);
    expect(plan.left.some((l) => l.includes("эфир"))).toBe(false);
    expect(plan.left).toEqual(
      expect.arrayContaining([
        "урок «Практика»: файлы (1) остаются в хранилище v3",
        "урок «Практика»: домашнее задание — позже",
        `тариф ${TARIFF}: доступ был 90 дн., в v4 бессрочный`,
        "закрытый канал курса: подключить в v4 вручную",
      ]),
    );
    const lines = planShopCarry({ ...emptyShop(), courses: [plan] });
    expect(lines.filter((l) => l.area === "courses" && l.action === "carry")).toHaveLength(1);
    expect(lines.filter((l) => l.area === "courses" && l.action === "check").length).toBe(
      plan.left.length,
    );
  });

  it("уроки у товара и тарифа, потоки и пройденные уроки; повтор ничего не задваивает", async () => {
    await pg.query(
      `insert into v4.products (id, bot_id, title, kind, status, base_price_minor)
       values ($1, $2, 'Школа', 'file', 'active', 10000)`,
      [COURSE, A],
    );
    await pg.query(
      `insert into v4.products (id, bot_id, parent_id, title, variant_label, kind, status, base_price_minor)
       values ($1, $2, $3, 'Школа', 'Без проверки', 'file', 'active', 5000)`,
      [TARIFF, A, COURSE],
    );
    const b1 = await touchBuyer(svc(), {
      botId: A,
      channel: "telegram",
      externalId: "v3-1",
      country: "KZ",
    });
    const b2 = await touchBuyer(svc(), {
      botId: A,
      channel: "telegram",
      externalId: "v3-2",
      country: "KZ",
    });
    await grant(COURSE, "601", b1);
    await grant(TARIFF, "602", b2);
    const plan = planCourseCarry(
      COURSE,
      "Школа",
      v3Course,
      [
        { item: "601", done: [L1, L2] },
        { item: "602", done: [L1] },
        { item: "699", done: [L1] },
      ],
      "Asia/Tashkent",
    );
    const snap = { ...emptyShop(), courses: [plan] };
    const first = await applyShopCarry(tenant(), A, snap);
    expect(first.checks.find((c) => c.reason.includes("без доступа"))?.reason).toContain("1");

    const lessons = await pg.query<{ product_id: string; title: string; open_day: number | null }>(
      "select product_id, title, open_day from v4.lessons where bot_id = $1 and product_id in ($2, $3) order by product_id, position",
      [A, COURSE, TARIFF],
    );
    expect(lessons.rows.filter((r) => r.product_id === COURSE).map((r) => r.title)).toEqual([
      "Знакомство",
      "Практика",
      "Итог",
    ]);
    expect(lessons.rows.filter((r) => r.product_id === TARIFF)).toHaveLength(3);
    const streams = await pg.query<{ n: number }>(
      "select count(*)::int as n from v4.course_streams where bot_id = $1 and product_id in ($2, $3)",
      [A, COURSE, TARIFF],
    );
    expect(streams.rows[0]!.n).toBe(2);

    // Ученик тарифа видит уроки своего тарифа, первый отмечен пройденным, как в v3.
    const seen = await buyerLessons(tenant(), A, b2, new Date("2027-03-01T00:00:00Z"));
    expect(seen.map((l) => [l.title, l.done])).toEqual([
      ["Знакомство", true],
      ["Практика", false],
      ["Итог", false],
    ]);
    const seen1 = await buyerLessons(tenant(), A, b1, new Date("2027-03-01T00:00:00Z"));
    expect(seen1.filter((l) => l.done).map((l) => l.title)).toEqual(["Знакомство", "Практика"]);
    // Тест «Итога» — у товара и у тарифа; урок с тестом не закрыть «Пройдено».
    expect(seen1.map((l) => l.quiz)).toEqual([false, false, true]);
    const quizzes = await pg.query<{ quiz: { pass: number } | null }>(
      "select quiz from v4.lessons where bot_id = $1 and product_id in ($2, $3) and title = 'Итог'",
      [A, COURSE, TARIFF],
    );
    expect(quizzes.rows.map((r) => r.quiz?.pass)).toEqual([100, 100]);
    expect(
      await completeFromChat(tenant(), {
        botId: A,
        buyerId: b1,
        lessonId: seen1[2]!.lessonId,
        now: new Date("2027-03-01T00:00:00Z"),
      }),
    ).toBe("quiz");
    // Тест, который продавец уже поменял в v4, повторный перенос не затирает.
    await tenant().call("set_lesson_quiz", {
      p_bot_id: A,
      p_lesson_id: seen1[2]!.lessonId,
      p_quiz: { ...plan.quizzes[0]!.quiz, pass: 50 },
      p_by: "seller:test",
    });
    const re = await tenant().call("carry_lesson_quizzes", {
      p_bot_id: A,
      p_product_id: COURSE,
      p_quizzes: plan.quizzes,
    });
    expect(re[0]?.carry_lesson_quizzes).toBe(0);
    // Эфир — у товара и тарифа, к своему потоку; повтор не задваивает.
    const lives = await pg.query<{ title: string; stream: boolean }>(
      "select title, stream_id is not null as stream from v4.course_lives where bot_id = $1 and product_id in ($2, $3)",
      [A, COURSE, TARIFF],
    );
    expect(lives.rows).toEqual([
      { title: "Разбор", stream: true },
      { title: "Разбор", stream: true },
    ]);
    const relives = await tenant().call("carry_lives", {
      p_bot_id: A,
      p_product_id: COURSE,
      p_lives: plan.lives,
    });
    expect(relives[0]?.carry_lives).toBe(0);

    const again = await tenant().call("carry_course", {
      p_bot_id: A,
      p_course: {
        product_id: COURSE,
        lessons: plan.lessons,
        streams: plan.streams,
        done: plan.done,
      },
    });
    expect(again[0]?.carry_course).toEqual({
      targets: 2,
      lessons: 0,
      streams: 0,
      done: 0,
      no_access: 1,
    });
  });

  it("курса нет в v4 — строка «проверить», ничего не записано", async () => {
    const plan = planCourseCarry(
      "17101710-0000-4000-8000-00000000c0ff",
      "Пропавший",
      v3Course,
      [],
      "UTC",
    );
    const r = await applyShopCarry(tenant(), A, { ...emptyShop(), courses: [plan] });
    expect(r.checks.some((c) => c.item === "Пропавший" && c.reason.includes("нет в v4"))).toBe(
      true,
    );
  });

  it("чтение v3: курсы с уроками и прохождения по позициям заказа", async () => {
    const db = fakeDb();
    db.tables.app_settings = [
      { bot_id: A, key: `course_${COURSE}`, value: JSON.stringify(v3Course) },
      {
        bot_id: A,
        key: "course_17101710-0000-4000-8000-00000000c009",
        value: JSON.stringify({ schedule: { mode: "all" }, lessons: [] }),
      },
      {
        bot_id: A,
        key: "course_run_601",
        value: JSON.stringify({ startedAt: "2026-11-01T00:00:00Z", done: [L1] }),
      },
      {
        bot_id: A,
        key: "course_run_777",
        value: JSON.stringify({ startedAt: "2026-11-01T00:00:00Z", done: [L1] }),
      },
      { bot_id: A, key: "consultant_profile", value: "{}" },
    ];
    db.tables.order_items = [
      { bot_id: A, id: "601", product_id: COURSE },
      { bot_id: A, id: "777", product_id: "17101710-0000-4000-8000-00000000c009" },
    ];
    db.tables.products = [{ bot_id: A, id: COURSE, name: "Школа" }];
    const ctx = { db, tenant: { id: A } } as unknown as TenantContext;
    const courses = await readV3Courses(ctx, "Asia/Tashkent");
    expect(courses).toHaveLength(1);
    expect(courses[0]).toMatchObject({ productId: COURSE, title: "Школа" });
    expect(courses[0]!.lessons).toHaveLength(3);
    expect(courses[0]!.done).toEqual([{ item: "601", lessons: [L1] }]);
  });
});

function emptyShop(): ShopSnapshot {
  return {
    openOrders: [],
    stock: [],
    discounts: [],
    promos: [],
    students: [],
    courses: [],
    vip: [],
    broadcasts: [],
    cabinetFiles: [],
    deliveryZones: [],
  };
}
