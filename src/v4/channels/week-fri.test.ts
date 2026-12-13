import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  extendV4Access,
  issueV4Certificate,
  resetV4Quiz,
  submitV4Homework,
} from "@/app/admin/v4-school.server";
import { moveV4Stock } from "@/app/admin/v4-today.server";
import { createOrder, recordPayment, refund } from "@/v4/core/money/money";
import { notificationButtons, notificationLine } from "@/v4/jobs/notify";
import { placeOrder, touchBuyer } from "@/v4/core/platform";
import { backInStockCard, studentCardText } from "../screens/school-stock";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { emptyMemory, shopTurn } from "./shop-turn";

/**
 * Пятница 11 декабря. Школа и склад на экране. Браузер подпись `seller:`
 * не присылает. Отмена из хода возвращает одну штуку.
 */

const A = "acacacac-0000-4000-8000-0000000000c1";
const shop: CheckoutShop = {
  physical: true,
  flowers: true,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: ["2026-12-20"],
  minDate: "2026-12-11",
};
const ctx = {
  tenant: { id: A, modules: { courses: true, profit: true } },
} as unknown as Parameters<typeof resetV4Quiz>[0];

let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("пятница: школа и склад на экране", () => {
  it("урок впереди закрыт, сброс начинает попытку с 1, грамота одна", async () => {
    const course = (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, title, kind, base_price_minor, term)
         values ($1, 'Курс', 'club', 1000, interval '30 days') returning id`,
        [A],
      )
    ).rows[0]!.id;
    const first = (
      await pg.query<{ id: string }>(
        `insert into v4.lessons (bot_id, product_id, title, position) values ($1, $2, 'Раз', 1) returning id`,
        [A, course],
      )
    ).rows[0]!.id;
    const second = (
      await pg.query<{ id: string }>(
        `insert into v4.lessons (bot_id, product_id, title, position) values ($1, $2, 'Два', 2) returning id`,
        [A, course],
      )
    ).rows[0]!.id;
    const who = await touchBuyer(db(), { botId: A, channel: "telegram", externalId: "pupil" });
    await pg.query("update v4.buyers set name = 'Айгерим', language = 'kk' where id = $1", [who]);
    const order = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [course],
      by: "bot",
    });
    if (!order.ok) throw new Error(order.code);
    await recordPayment(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 1000,
      currency: "KZT",
      method: "transfer",
      externalRef: "fri-course",
      by: "seller",
    });
    const locked = await submitV4Homework(
      ctx,
      { buyerId: who, lessonId: second, body: "рано", by: "seller:panel" },
      db(),
    );
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.code).toBe("lesson_locked");
    await db().call("submit_quiz", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: first,
      p_passed: false,
      p_by: "buyer:a",
    });
    const reset = await resetV4Quiz(
      ctx,
      { buyerId: who, lessonId: first, by: "seller:panel" },
      db(),
    );
    expect(reset.ok).toBe(true);
    await db().call("submit_quiz", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: first,
      p_passed: true,
      p_by: "buyer:a",
    });
    const n = await pg.query<{ n: number }>(
      "select n from v4.quiz_attempts where buyer_id = $1 and lesson_id = $2",
      [who, first],
    );
    expect(n.rows.map((r) => r.n)).toEqual([1]);
    await db().call("submit_quiz", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: second,
      p_passed: true,
      p_by: "buyer:a",
    });
    const paper = await issueV4Certificate(
      ctx,
      {
        buyerId: who,
        productId: course,
        holder: "Айгерим",
        lang: "ru",
        shopBase: "https://shop.test/s/demo",
      },
      db(),
    );
    const again = await issueV4Certificate(
      ctx,
      { buyerId: who, productId: course, holder: "Айгерим", lang: "ru" },
      db(),
    );
    expect(paper.ok && paper.value).toContain("Сертификат");
    expect(paper.ok && paper.value).toContain("Айгерим");
    expect(paper.ok && paper.value).toMatch(
      /https:\/\/shop\.test\/s\/demo\/cert\/[2-9A-HJ-NP-Z]{12}$/,
    );
    expect(again.ok).toBe(true);
    const certs = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.certificates where buyer_id = $1",
      [who],
    );
    expect(certs.rows[0]!.n).toBe(1);
    // Покупателю — одно уведомление о сертификате (101, 18.1), повторная выдача второго не ставит.
    const note = await pg.query<{ params: Record<string, unknown> }>(
      "select params from v4.notifications where bot_id = $1 and kind = 'certificate'",
      [A],
    );
    expect(note.rows).toHaveLength(1);
    expect(
      notificationLine(
        {
          id: 1,
          botId: A,
          audience: "buyer",
          kind: "certificate",
          caseId: null,
          orderId: null,
          params: note.rows[0]!.params,
        },
        "ru",
      ),
    ).toMatch(/^🎓 Курс «.+» пройден! Сертификат выдан на имя: Айгерим\.$/);
    // Код проверки (154): ученику — ссылка на страницу сертификата, как в v3.
    const code = String(note.rows[0]!.params.code ?? "");
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{12}$/);
    expect(
      notificationLine(
        {
          id: 1,
          botId: A,
          audience: "buyer",
          kind: "certificate",
          caseId: null,
          orderId: null,
          params: note.rows[0]!.params,
        },
        "ru",
        "https://shop.test/s/demo",
      ),
    ).toMatch(new RegExp(`\\nhttps://shop\\.test/s/demo/cert/${code}$`));
    const page = (await db().call("certificate_by_code", { p_bot_id: A, p_code: code }))[0]
      ?.certificate_by_code as Record<string, unknown>;
    expect(page).toMatchObject({ student: "Айгерим", no: 1, revoked: false });
    const access = await pg.query<{ id: string; ends_at: Date }>(
      "select id, ends_at from v4.access where order_id = $1",
      [order.value.id],
    );
    const later = new Date(
      new Date(access.rows[0]!.ends_at).getTime() + 86400000 * 10,
    ).toISOString();
    const extended = await extendV4Access(
      ctx,
      { accessId: access.rows[0]!.id, endsAt: later, by: "seller:panel" },
      db(),
    );
    expect(extended.ok).toBe(true);
    const rows = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.access where buyer_id = $1",
      [who],
    );
    expect(rows.rows[0]!.n).toBe(2);
    const gone = await refund(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 1000,
      reason: "возврат",
      externalRef: "fri-refund",
      by: "seller",
    });
    if (!gone.ok) throw new Error(gone.code);
    const blocked = await extendV4Access(
      ctx,
      { accessId: access.rows[0]!.id, endsAt: later, by: "seller:panel" },
      db(),
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.code).toBe("access_revoked");
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      expect(
        studentCardText({ name: "Айгерим", lessons: 1, endsAt: null, language: "kk", lang }),
      ).toContain("Айгерим");
    }
  });

  it("отмена из хода возвращает одну штуку, повтор вторую не кладёт", async () => {
    const box = (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, title, kind, base_price_minor, track_stock)
         values ($1, 'Короб', 'file', 1000, true) returning id`,
        [A],
      )
    ).rows[0]!.id;
    await db().call("move_stock", {
      p_bot_id: A,
      p_product_id: box,
      p_delta: 1,
      p_reason: "receipt",
      p_external_ref: "fri-in",
      p_created_by: "seller:panel",
    });
    const who = await touchBuyer(db(), { botId: A, channel: "telegram", externalId: "box" });
    const order = await placeOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [box],
      by: "bot",
    });
    if (!order.ok) throw new Error(order.code);
    const mid = await db().call("stock_on_hand", { p_bot_id: A, p_product_id: box });
    expect(Number(mid[0]?.stock_on_hand)).toBe(0);
    const memory = emptyMemory();
    memory.orderId = order.value.id;
    const tap = { kind: "button" as const, data: "cancel" };
    await shopTurn(db(), { botId: A, channel: "telegram", chatId: "box", shop, memory, tap });
    await shopTurn(db(), { botId: A, channel: "telegram", chatId: "box", shop, memory, tap });
    const back = await db().call("stock_on_hand", { p_bot_id: A, p_product_id: box });
    expect(Number(back[0]?.stock_on_hand)).toBe(1);
    const moves = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.stock_moves where product_id = $1 and reason = 'return'",
      [box],
    );
    expect(moves.rows[0]!.n).toBe(1);
  });

  it("приход с экрана не пишет выручку, оператор склад и доступ не двигает", async () => {
    const lamp = (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, title, kind, base_price_minor, track_stock)
         values ($1, 'Лампа', 'file', 3000, true) returning id`,
        [A],
      )
    ).rows[0]!.id;
    const before = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.ledger where bot_id = $1",
      [A],
    );
    const first = await moveV4Stock(
      ctx,
      {
        productId: lamp,
        reason: "receipt",
        qty: 2,
        ref: "fri-lamp",
        by: "seller:panel",
        lang: "ru",
      },
      db(),
    );
    const second = await moveV4Stock(
      ctx,
      {
        productId: lamp,
        reason: "receipt",
        qty: 2,
        ref: "fri-lamp",
        by: "seller:panel",
        lang: "ru",
      },
      db(),
    );
    expect(first.ok && first.value).toContain("Приход");
    expect(second.ok).toBe(true);
    const on = await db().call("stock_on_hand", { p_bot_id: A, p_product_id: lamp });
    expect(Number(on[0]?.stock_on_hand)).toBe(2);
    const ledger = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.ledger where bot_id = $1",
      [A],
    );
    expect(ledger.rows[0]!.n).toBe(before.rows[0]!.n);
    const back = backInStockCard({ title: "Лампа", productId: lamp, lang: "ru" });
    expect(
      notificationLine(
        {
          id: 1,
          botId: A,
          audience: "buyer",
          kind: "waitlist_back",
          caseId: null,
          orderId: null,
          params: { title: "Лампа", product_id: lamp },
        },
        "ru",
      ),
    ).toBe(back.text);
    // «Купить» под уведомлением открывает товар в чате (open:), а не теряется.
    expect(
      notificationButtons(
        {
          id: 1,
          botId: A,
          audience: "buyer",
          kind: "waitlist_back",
          caseId: null,
          orderId: null,
          params: { title: "Лампа", product_id: lamp },
        },
        "ru",
      ),
    ).toEqual([{ label: back.buttons[0]!.label, data: `open:${lamp}` }]);
    const school = readFileSync("src/app/admin/v4-school.functions.ts", "utf8");
    expect(school).not.toMatch(/by:\s*z\./);
    expect(school).toMatch(/requireAdminModule\("courses", undefined, \{ v4: true \}\)/);
    for (const file of [
      "src/app/operator/v4-attention.functions.ts",
      "src/app/operator/v4-client.functions.ts",
    ]) {
      const body = readFileSync(file, "utf8");
      expect(body).not.toContain("move_stock");
      expect(body).not.toContain("extend_access");
    }
  });
});
