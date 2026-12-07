import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { isLessonsWord } from "./lessons-chat";
import { emptyMemory, shopTurn } from "./shop-turn";

/**
 * Уроки в чате бота (069): ученик пишет «уроки» — видит свои уроки, открытые
 * кнопками, закрытые с датой; кнопка урока — текст и ссылка; «Пройдено» дважды —
 * одна отметка; закрытый урок текста не показывает; чужой ученик урок не видит;
 * в Direct не больше трёх кнопок и длинный текст обрезан; без доступа — каталог.
 */
const A = "a7a7a7a7-0000-4000-8000-000000006901";
let pg: PGlite;
const L: string[] = [];
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "kaspi", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

async function student(ext: string, channel: string, language: string, course: string | null) {
  const b = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', $2) returning id",
      [A, language],
    )
  ).rows[0]!.id;
  await pg.query(
    "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, $2, $3, $4)",
    [A, channel, ext, b],
  );
  if (course)
    await pg.query(
      `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
       values ($1, $2, $3, 'club', 'active', 'manual', now() - interval '3 days', now() + interval '60 days', 'test')`,
      [A, b, course],
    );
  return b;
}

const turn = (
  chatId: string,
  tap: { kind: "text"; text: string } | { kind: "button"; data: string },
  channel: "telegram" | "instagram" = "telegram",
) => shopTurn(pgliteV4(pg), { botId: A, channel, chatId, shop, memory: emptyMemory(), tap });

async function card(
  chatId: string,
  tap: { kind: "text"; text: string } | { kind: "button"; data: string },
  channel: "telegram" | "instagram" = "telegram",
) {
  const r = await turn(chatId, tap, channel);
  if (r.delivery?.op !== "send") throw new Error("нет карточки");
  return r.delivery.card;
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const course = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Ресницы с нуля', 'club', 1000000) returning id",
      [A],
    )
  ).rows[0]!.id;
  const lessons: [string, number, string | null, string | null][] = [
    ["Инструменты", 0, "Пинцеты и клей. ".repeat(250), "https://youtu.be/one"],
    ["Изгибы", 2, null, null],
    ["Объёмы", 30, "Секрет объёма", "https://youtu.be/three"],
  ];
  for (const [i, [title, day, body, link]] of lessons.entries())
    L.push(
      (
        await pg.query<{ id: string }>(
          "insert into v4.lessons (bot_id, product_id, title, position, open_day, body, link) values ($1, $2, $3, $4, $5, $6, $7) returning id",
          [A, course, title, i + 1, day, body, link],
        )
      ).rows[0]!.id,
    );
  await student("9101", "telegram", "ru", course);
  await student("ig-9102", "instagram", "kk", course);
  await student("9103", "telegram", "ru", null);
  await student("9104", "telegram", "ru", course);
}, 60_000);
afterAll(async () => pg?.close());

describe("уроки в боте", () => {
  it("слово «уроки» на 4 языках", () => {
    for (const w of ["Уроки", "мои уроки!", "сабақтар", "Lessons", "darslar"])
      expect(isLessonsWord(w)).toBe(true);
    expect(isLessonsWord("сколько стоит курс")).toBe(false);
  });

  it("«уроки» — список: открытые кнопками, закрытый с датой", async () => {
    const c = await card("9101", { kind: "text", text: "уроки" });
    expect(c.text).toContain("«Ресницы с нуля»");
    expect(c.text).toContain("1. Инструменты");
    expect(c.text).toMatch(/3\. Объёмы · откроется \d\d\.\d\d\.\d{4}/);
    expect(c.buttons.map((b) => b.data)).toEqual([`lesson:${L[0]}`, `lesson:${L[1]}`]);
  });

  it("кнопка урока — текст и ссылка; «Пройдено» дважды — одна отметка", async () => {
    const c = await card("9101", { kind: "button", data: `lesson:${L[0]}` });
    expect(c.text).toContain("Урок открыт");
    expect(c.text).toContain("Пинцеты и клей.");
    expect(c.buttons.find((b) => b.url)?.url).toBe("https://youtu.be/one");
    expect(c.buttons.map((b) => b.data)).toContain(`ldone:${L[0]}`);
    const d1 = await card("9101", { kind: "button", data: `ldone:${L[0]}` });
    expect(d1.text).toContain("Отметили: урок пройден.");
    expect(d1.buttons.map((b) => b.data)).not.toContain(`ldone:${L[0]}`);
    await card("9101", { kind: "button", data: `ldone:${L[0]}` });
    const n = (
      await pg.query<{ n: number }>(
        "select count(*)::int as n from v4.lesson_progress where lesson_id = $1",
        [L[0]],
      )
    ).rows[0]!.n;
    expect(n).toBe(1);
    const list = await card("9101", { kind: "text", text: "уроки" });
    expect(list.text).toContain("1. Инструменты ✓ пройден");
    expect(list.buttons[0]!.data).toBe(`lesson:${L[1]}`);
  });

  it("урок, открытый по дате, открывается и при неотмеченном предыдущем — с напоминанием (17.1)", async () => {
    const c = await card("9104", { kind: "button", data: `lesson:${L[1]}` });
    expect(c.text).toContain("Урок открыт");
    expect(c.text).toContain("Предыдущий урок ещё не отмечен");
    expect(c.buttons.map((b) => b.data)).toContain(`ldone:${L[1]}`);
    await card("9104", { kind: "button", data: `ldone:${L[1]}` });
    expect(
      (
        await pg.query(
          `select 1 from v4.lesson_progress p
           join v4.buyer_channels c on c.buyer_id = p.buyer_id
           where c.external_id = '9104' and p.lesson_id = $1`,
          [L[1]],
        )
      ).rows,
    ).toHaveLength(1);
  });

  it("урок без текста и ссылки — «пришлёт продавец»", async () => {
    const c = await card("9101", { kind: "button", data: `lesson:${L[1]}` });
    expect(c.text).toContain("Материал урока пришлёт продавец.");
  });

  it("закрытый урок — дата, без текста; «Пройдено» не ставится", async () => {
    const c = await card("9101", { kind: "button", data: `lesson:${L[2]}` });
    expect(c.text).toContain("Урок ещё не открылся");
    expect(c.text).not.toContain("Секрет объёма");
    expect(c.buttons.some((b) => b.url)).toBe(false);
    await card("9101", { kind: "button", data: `ldone:${L[2]}` });
    expect(
      (await pg.query("select 1 from v4.lesson_progress where lesson_id = $1", [L[2]])).rows,
    ).toHaveLength(0);
  });

  it("чужой ученик урок не видит; без доступа «уроки» — каталог", async () => {
    const c = await card("9103", { kind: "button", data: `lesson:${L[0]}` });
    expect(c.text).toContain("Доступа к этому уроку нет");
    expect(c.text).not.toContain("Пинцеты");
    const none = await card("9103", { kind: "text", text: "уроки" });
    expect(none.text).toContain("Курсов с открытым доступом у вас пока нет");
    expect(none.buttons.map((b) => b.data)).toEqual(["cart"]);
  });

  it("Direct: урок за третьей кнопкой открывается номером, покупатель видит текст", async () => {
    const course = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Четыре шага', 'club', 100) returning id",
        [A],
      )
    ).rows[0]!.id;
    const titles = ["Раз", "Два", "Три", "Четыре"];
    for (const [i, title] of titles.entries())
      await pg.query(
        "insert into v4.lessons (bot_id, product_id, title, position, open_day, body) values ($1, $2, $3, $4, 0, $5)",
        [A, course, title, i + 1, `Текст ${title}`],
      );
    await student("ig-four", "instagram", "ru", course);
    const list = await shopTurn(pgliteV4(pg), {
      botId: A,
      channel: "instagram",
      chatId: "ig-four",
      shop,
      memory: emptyMemory(),
      tap: { kind: "text", text: "уроки" },
    });
    if (list.delivery?.op !== "send") throw new Error("нет списка");
    expect(list.delivery.card.buttons.length).toBeLessThanOrEqual(3);
    expect(list.delivery.card.text).toContain("Или напишите номер:");
    expect(list.delivery.card.text).toContain("4. 4. Четыре");
    expect(list.memory.choices?.data).toHaveLength(4);
    const first = await shopTurn(pgliteV4(pg), {
      botId: A,
      channel: "instagram",
      chatId: "ig-four",
      shop,
      memory: structuredClone(list.memory),
      tap: { kind: "text", text: "1" },
    });
    if (first.delivery?.op !== "send") throw new Error("нет первого");
    expect(first.delivery.card.text).toContain("Текст Раз");
    const fourth = await shopTurn(pgliteV4(pg), {
      botId: A,
      channel: "instagram",
      chatId: "ig-four",
      shop,
      memory: structuredClone(list.memory),
      tap: { kind: "text", text: "4" },
    });
    if (fourth.delivery?.op !== "send") throw new Error("нет четвёртого");
    expect(fourth.delivery.card.text).toContain("Урок открыт");
    expect(fourth.delivery.card.text).toContain("Предыдущий урок ещё не отмечен");
  });

  it("Direct: на казахском, не больше трёх кнопок, длинный текст обрезан", async () => {
    const list = await card("ig-9102", { kind: "text", text: "сабақтар" }, "instagram");
    expect(list.text).toContain("Сіздің сабақтарыңыз");
    const c = await card("ig-9102", { kind: "button", data: `lesson:${L[0]}` }, "instagram");
    expect(c.buttons.length).toBeLessThanOrEqual(3);
    expect(c.buttons.some((b) => b.url === "https://youtu.be/one")).toBe(true);
    expect(c.text.length).toBeLessThan(1000);
    expect(c.text).toContain("…");
  });

  it("обрезанный урок говорит, что продолжение в кабинете, и даёт ссылку туда (17.2)", async () => {
    const r = await shopTurn(pgliteV4(pg), {
      botId: A,
      channel: "telegram",
      chatId: "9104",
      shop,
      memory: emptyMemory(),
      tap: { kind: "button", data: `lesson:${L[0]}` },
      appUrl: "https://frogflow.tech/",
    });
    if (r.delivery?.op !== "send") throw new Error("нет урока");
    const c = r.delivery.card;
    expect(c.text).toContain("Полностью урок — в кабинете.");
    const full = c.buttons.find((b) => b.label === "Полный текст");
    expect(full?.url).toMatch(new RegExp(`^https://frogflow\\.tech/c/${A}/[\\w-]{20,}$`));
    const token = full!.url!.split("/").pop()!;
    const items = await pg.query(
      "select * from v4.cabinet_items($1, encode(sha256(convert_to($2, 'utf8')), 'hex'))",
      [A, token],
    );
    expect(items.rows.length).toBeGreaterThan(0);
    // Короткий урок ссылку не выпускает.
    const short = await card("9101", { kind: "button", data: `lesson:${L[1]}` });
    expect(short.buttons.some((b) => b.label === "Полный текст")).toBe(false);
    expect(short.text).not.toContain("в кабинете");
  });

  it("Direct: обрезанный урок на казахском — приписка про кабинет, текст в пределах", async () => {
    const r = await shopTurn(pgliteV4(pg), {
      botId: A,
      channel: "instagram",
      chatId: "ig-9102",
      shop,
      memory: emptyMemory(),
      tap: { kind: "button", data: `lesson:${L[0]}` },
      appUrl: "https://frogflow.tech",
    });
    if (r.delivery?.op !== "send") throw new Error("нет урока");
    const c = r.delivery.card;
    expect(c.text).toContain("кабинетте");
    expect(c.text.length).toBeLessThan(1000);
    expect(c.buttons.length).toBeLessThanOrEqual(3);
    expect(c.buttons.some((b) => b.url?.startsWith(`https://frogflow.tech/c/${A}/`))).toBe(true);
  });
});
