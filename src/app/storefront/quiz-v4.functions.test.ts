import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import {
  QP1,
  QP2,
  QP3,
  QP4,
  QUIZ_ANSWERS,
  QUIZ_EXPECTED,
  QUIZ_JSON,
} from "../../../tests/quiz-fixture";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import type { Tenant } from "@/core/tenant/types";

/**
 * Квиз на сайте магазина v4 (вопрос 5 передачи 13.12): вопросы и подбор — из
 * схемы v4 (126), те же ответы дают те же товары, что в чате v4 и у магазина v3.
 * Квиз v3 в app_settings магазину v4 не показывается.
 */
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let parse: (d: unknown) => unknown = (d) => d;
    const b = {
      validator(v: (d: unknown) => unknown) {
        parse = v;
        return b;
      },
      handler(h: (a: { data: unknown }) => unknown) {
        return (a: { data: unknown }) => h({ data: parse(a.data) });
      },
    };
    return b;
  },
}));
const SHOP = "bbbbbbbb-0000-4000-8000-0000000004a1";
let pg: PGlite;
const db = fakeDb();
const tenant = {
  id: SHOP,
  archived: false,
  modules: { shop: true, web_storefront: true, quiz: true, stock: true },
  settings: { served_by: "v4", slug: "shop" },
} as unknown as Tenant;
vi.mock("@/core/tenant/resolve.server", () => ({
  resolveTenant: async () => tenant,
  tenantContext: (t: Tenant) => ({ tenant: t, db, timezone: "Asia/Almaty" }),
}));
vi.mock("@/v4/core/db", async (orig) => ({
  ...(await orig<typeof import("@/v4/core/db")>()),
  postgrestV4Db: () => pgliteV4(pg, { botId: SHOP }),
}));
vi.mock("@/core/storefront/catalog", () => ({
  storeProductsByIds: async (_c: unknown, ids: string[]) => ids.map((id) => ({ id })),
}));

const { storeQuizFn, storeQuizResultFn } = await import("./quiz.functions");

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [SHOP]);
  const add = (id: string, title: string, keywords: string[] = [], track = false) =>
    pg.query(
      `insert into v4.products (id, bot_id, title, kind, base_price_minor, keywords, track_stock, physical)
       values ($1, $2, $3, 'file', 100000, $4, $5, $5)`,
      [id, SHOP, title, keywords, track],
    );
  await add(QP1, "Прописи для детей");
  await add(QP2, "Пазлы детские");
  await add(QP3, "Ежедневник", ["взросл"]);
  // Подходит по тегам, но на складе ноль — в подборе не участвует.
  await add(QP4, "Прописи детские, редкие", [], true);
  await pgliteV4(pg, { botId: SHOP }).call("set_quiz", {
    p_bot_id: SHOP,
    p_quiz: JSON.parse(QUIZ_JSON),
  });
  // Квиз v3 того же магазина: магазину на v4 его не показываем.
  db.tables.app_settings = [
    {
      bot_id: SHOP,
      key: "quiz",
      value: JSON.stringify({
        questions: [{ text: "Старый", options: [{ label: "x", tags: "x" }] }],
      }),
    },
  ];
}, 60_000);
afterAll(async () => pg.close());

describe("квиз на сайте магазина v4", () => {
  it("вопросы — из схемы v4, без тегов", async () => {
    const q = await storeQuizFn({ data: { slug: "shop" } });
    expect(q.intro).toBe("Подберём за минуту");
    expect(q.questions.map((x) => x.text)).toEqual(["Для кого?", "Что нужно?"]);
    expect(JSON.stringify(q)).not.toContain("дет");
  });

  it("те же ответы — те же товары, что у магазина v3 и в чате; закончившийся не предлагается", async () => {
    const r = await storeQuizResultFn({ data: { slug: "shop", answers: QUIZ_ANSWERS } });
    expect(r.map((p) => p.id)).toEqual(QUIZ_EXPECTED);
    expect(r.map((p) => p.id)).not.toContain(QP4);
  });

  it("квиз не настроен — «не готов», а не подбор по старому квизу v3", async () => {
    await pg.query("delete from v4.quizzes where bot_id = $1", [SHOP]);
    const q = await storeQuizFn({ data: { slug: "shop" } });
    expect(q.questions).toEqual([]);
    await expect(storeQuizResultFn({ data: { slug: "shop", answers: [0] } })).rejects.toBeTruthy();
  });
});
