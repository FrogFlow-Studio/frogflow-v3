import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as cards from "../channels/card";
import { CARD_LANGS } from "../channels/card";
import { buyerLessons, lessonChatCard } from "../channels/lessons-chat";
import { checkoutView, emptyDraft, pressCheckout, typeCheckout } from "../channels/checkout-card";
import { closeOrder, createOrder, recordPayment, refund } from "../core/money/money";
import {
  addLesson,
  advanceFulfillment,
  joinWaitlist,
  moveStock,
  placeOrder,
  salesDays,
  stocktake,
} from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import * as school from "./school-stock";
import {
  accessClosedCard,
  backInStockCard,
  certificateCard,
  flowerCard,
  fulfillmentDelivery,
  partialOrderCard,
  remindCard,
  schoolScreen,
  stockLine,
  stockLowText,
  studentCardText,
  warehouseLine,
  zoneButton,
} from "./school-stock";

/**
 * Пятница: школа и склад. Строка в базе и текст, который видит ученик или продавец.
 */

const A = "ffffffff-0000-4000-8000-000000000045";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

async function buyer(name?: string): Promise<string> {
  const row = await pg.query<{ id: string }>(
    "insert into v4.buyers (bot_id, language, name) values ($1, 'ru', $2) returning id",
    [A, name ?? null],
  );
  return row.rows[0]!.id;
}

async function product(input: {
  title: string;
  kind: "file" | "club";
  price: number;
  track?: boolean;
  term?: boolean;
}): Promise<string> {
  const row = await pg.query<{ id: string }>(
    `insert into v4.products (bot_id, title, kind, base_price_minor, track_stock, term)
     values ($1, $2, $3, $4, $5, case when $6 then interval '30 days' else null end)
     returning id`,
    [A, input.title, input.kind, input.price, input.track ?? false, input.term ?? false],
  );
  return row.rows[0]!.id;
}

async function localDate(plusDays: number): Promise<string> {
  const row = await pg.query<{ d: string }>(
    "select ((now() at time zone 'Asia/Almaty')::date + $1::int)::text d",
    [plusDays],
  );
  return row.rows[0]!.d;
}

describe("школа и склад", () => {
  it("оплата открывает доступ на срок и ту же карточку урока для чата и Mini App", async () => {
    const course = await product({ title: "Курс", kind: "club", price: 10000, term: true });
    const lesson = await addLesson(db(), {
      botId: A,
      productId: course,
      title: "Первый урок",
      position: 1,
    });
    if (!lesson.ok) throw new Error(lesson.code);
    const before = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.products where bot_id = $1",
      [A],
    );
    const who = await buyer("Айгерим");
    const order = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [course],
      by: "bot",
    });
    if (!order.ok) throw new Error(order.code);
    const pay = await recordPayment(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 10000,
      currency: "KZT",
      method: "transfer",
      externalRef: "school-pay",
      by: "seller",
    });
    if (!pay.ok) throw new Error(pay.code);
    const access = await pg.query<{ ends_at: Date }>(
      "select ends_at from v4.access where order_id = $1 and status = 'active'",
      [order.value.id],
    );
    expect(access.rows).toHaveLength(1);
    expect(access.rows[0]!.ends_at).toBeTruthy();
    // Карточка урока одна — та, что рисует чат (17.6).
    const [mine] = await buyerLessons(db(), A, who);
    expect(mine?.lessonId).toBe(lesson.value);
    const chat = lessonChatCard(mine!, "ru", "telegram");
    expect(chat.buttons.map((b) => b.data)).toContain(`ldone:${lesson.value}`);
    expect(chat.text.startsWith("Урок открыт")).toBe(true);
    expect(chat.text).toContain("Первый урок");
    const after = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.products where bot_id = $1",
      [A],
    );
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
  });

  it("домашка и сданный тест открывают следующий урок; пауза и сброс у продавца; сертификат с кириллицей", async () => {
    const course = await product({ title: "Поток", kind: "club", price: 10000, term: true });
    const first = await addLesson(db(), {
      botId: A,
      productId: course,
      title: "Домашка",
      position: 1,
    });
    const second = await addLesson(db(), {
      botId: A,
      productId: course,
      title: "Тест",
      position: 1,
    });
    const third = await addLesson(db(), {
      botId: A,
      productId: course,
      title: "Ещё раз",
      position: 1,
    });
    if (!first.ok || !second.ok || !third.ok) throw new Error("lesson");
    const positions = await pg.query<{ position: number; title: string }>(
      "select position, title from v4.lessons where product_id = $1 order by position",
      [course],
    );
    expect(positions.rows.map((r) => r.position)).toEqual([1, 2, 3]);
    const who = await buyer("Айгерим");
    await pg.query(
      `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
       values ($1, $2, $3, 'club', 'active', 'manual', now(), now() + interval '30 days', 'seller:test')`,
      [A, who, course],
    );
    const next = await db().call("submit_homework", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: first.value,
      p_body: "решила задачу",
      p_by: "buyer:a",
    });
    expect(next[0]?.submit_homework).toBe(second.value);
    const homework = await pg.query<{ body: string }>(
      "select body from v4.homework where buyer_id = $1 and lesson_id = $2",
      [who, first.value],
    );
    expect(homework.rows[0]!.body).toBe("решила задачу");
    // Продавец сдал за ученика с экрана — учёт помнит, кто сдал.
    await db().call("submit_homework", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: first.value,
      p_body: "сдала устно, записал продавец",
      p_by: "seller:Анна",
    });
    const by = await pg.query<{ submitted_by: string; body: string }>(
      "select submitted_by, body from v4.homework where buyer_id = $1 and lesson_id = $2",
      [who, first.value],
    );
    expect(by.rows[0]).toEqual({
      submitted_by: "seller:Анна",
      body: "сдала устно, записал продавец",
    });
    const opened = (await buyerLessons(db(), A, who)).find((l) => l.lessonId === second.value);
    expect(opened?.open).toBe(true);
    expect(lessonChatCard(opened!, "ru", "telegram").text).toContain("Урок открыт");

    await expect(
      db().call("pause_quiz", {
        p_bot_id: A,
        p_buyer_id: who,
        p_lesson_id: second.value,
        p_by: "buyer:a",
      }),
    ).rejects.toThrow(/not_seller/);
    const paused = await db().call("pause_quiz", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: second.value,
      p_by: "seller:karim",
    });
    expect(paused[0]?.pause_quiz).toBe(true);
    await expect(
      db().call("submit_quiz", {
        p_bot_id: A,
        p_buyer_id: who,
        p_lesson_id: second.value,
        p_passed: true,
        p_by: "buyer:a",
      }),
    ).rejects.toThrow(/quiz_paused/);
    const kept = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.quiz_attempts where buyer_id = $1 and lesson_id = $2",
      [who, second.value],
    );
    await db().call("reset_quiz", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: second.value,
      p_by: "seller:karim",
    });
    const still = await pg.query<{ n: number; paused: boolean }>(
      "select count(*)::int n, bool_or(paused) paused from v4.quiz_attempts where buyer_id = $1 and lesson_id = $2",
      [who, second.value],
    );
    expect(kept.rows[0]!.n).toBeGreaterThan(0);
    expect(still.rows[0]!.n).toBe(0);
    const passed = await db().call("submit_quiz", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: second.value,
      p_passed: true,
      p_by: "buyer:a",
    });
    expect(passed[0]?.submit_quiz).toBe(third.value);
    const attempt = await pg.query<{ passed: boolean }>(
      "select passed from v4.quiz_attempts where buyer_id = $1 and lesson_id = $2 and passed",
      [who, second.value],
    );
    expect(attempt.rows).toHaveLength(1);
    await db().call("submit_quiz", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: third.value,
      p_passed: true,
      p_by: "buyer:a",
    });
    const holder = await db().call("issue_certificate", {
      p_bot_id: A,
      p_buyer_id: who,
      p_product_id: course,
      p_holder: "Айгерим",
    });
    expect(holder[0]?.issue_certificate).toBe("Айгерим");
    const saved = await pg.query<{ holder: string }>(
      "select holder from v4.certificates where buyer_id = $1 and product_id = $2",
      [who, course],
    );
    expect(saved.rows[0]!.holder).toBe("Айгерим");
    const paper = certificateCard("Айгерим", "ru");
    expect(paper.text).toBe("Сертификат\nАйгерим");
    const screen = schoolScreen({
      lessons: positions.rows.map((r) => ({
        title: r.title,
        id: r.title,
      })),
      lang: "ru",
    });
    expect(screen).toContain("Школа");
    expect(screen).toContain("Домашка");
    expect(screen).toContain(`1. ${positions.rows[0]!.title}`);
    for (const lang of CARD_LANGS) {
      const card = studentCardText({
        name: "Айгерим",
        lessons: 3,
        endsAt: "2026-12-29T00:00:00.000Z",
        language: "ru",
        lang,
      });
      expect(card).toContain("Айгерим");
      expect(card.split("\n").length).toBeGreaterThan(2);
    }
  });

  it("продление пишет новую дату и событие, старая строка на месте; возврат снимает с канала", async () => {
    const course = await product({ title: "Клуб", kind: "club", price: 10000, term: true });
    const who = await buyer();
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
      amountMinor: 10000,
      currency: "KZT",
      method: "transfer",
      externalRef: "extend-pay",
      by: "seller",
    });
    const old = await pg.query<{ id: string; ends_at: Date }>(
      "select id, ends_at from v4.access where order_id = $1",
      [order.value.id],
    );
    const oldEnds = new Date(old.rows[0]!.ends_at).toISOString();
    const later = new Date(new Date(oldEnds).getTime() + 10 * 24 * 60 * 60 * 1000).toISOString();
    const created = await db().call("extend_access", {
      p_bot_id: A,
      p_access_id: old.rows[0]!.id,
      p_ends_at: later,
      p_by: "seller:karim",
    });
    expect(created[0]?.extend_access).toBeTruthy();
    expect(String(created[0]?.extend_access)).not.toBe(old.rows[0]!.id);
    const rows = await pg.query<{ id: string; ends_at: Date }>(
      "select id, ends_at from v4.access where buyer_id = $1 order by starts_at",
      [who],
    );
    expect(rows.rows).toHaveLength(2);
    expect(new Date(rows.rows[0]!.ends_at).toISOString()).toBe(oldEnds);
    const event = await pg.query<{ ends_at: Date }>(
      "select ends_at from v4.access_events where access_id = $1 and kind = 'extended'",
      [created[0]?.extend_access],
    );
    expect(event.rows).toHaveLength(1);
    const gone = await refund(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 10000,
      reason: "возврат курса",
      externalRef: "extend-refund",
      by: "seller",
    });
    if (!gone.ok) throw new Error(gone.code);
    const access = await pg.query<{ status: string }>(
      "select status from v4.access where order_id = $1",
      [order.value.id],
    );
    expect(access.rows.map((r) => r.status)).toEqual(["revoked"]);
    const again = new Date(new Date(oldEnds).getTime() + 40 * 24 * 60 * 60 * 1000).toISOString();
    await expect(
      db().call("extend_access", {
        p_bot_id: A,
        p_access_id: old.rows[0]!.id,
        p_ends_at: again,
        p_by: "seller:karim",
      }),
    ).rejects.toThrow(/access_revoked/);
    const jobs = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.jobs where bot_id = $1 and kind = 'club_remove' and payload->>'access_id' = $2",
      [A, old.rows[0]!.id],
    );
    expect(jobs.rows[0]!.n).toBe(1);
    expect(accessClosedCard("ru").text).toBe("Доступ закрыт");
    expect(accessClosedCard("kk").text).toContain("Қолжетімділік");
  });

  it("шаги выдачи без перескока, покупатель видит правку той же карточки", async () => {
    const bouquet = await product({ title: "Букет", kind: "file", price: 5000, track: true });
    await moveStock(db(), {
      botId: A,
      productId: bouquet,
      delta: 2,
      reason: "receipt",
      externalRef: "steps-in",
      by: "seller",
    });
    const placed = await placeOrder(db(), {
      botId: A,
      buyerId: await buyer(),
      country: "KZ",
      productIds: [bouquet],
      by: "bot",
    });
    if (!placed.ok) throw new Error(placed.code);
    const first = await advanceFulfillment(db(), {
      botId: A,
      orderId: placed.value.id,
      step: "accepted",
      by: "seller",
    });
    if (!first.ok) throw new Error(first.code);
    const sent = fulfillmentDelivery({ no: placed.value.no, step: "accepted", messageId: null });
    expect(sent.op).toBe("send");
    if (sent.op !== "send") return;
    expect(sent.card.text).toContain("Принят");
    const skip = await advanceFulfillment(db(), {
      botId: A,
      orderId: placed.value.id,
      step: "ready",
      by: "seller",
    });
    expect(skip.ok).toBe(false);
    const messageId = "card-1";
    for (const step of ["working", "ready", "handed"] as const) {
      const moved = await advanceFulfillment(db(), {
        botId: A,
        orderId: placed.value.id,
        step,
        by: "seller",
      });
      if (!moved.ok) throw new Error(moved.code);
      const edit = fulfillmentDelivery({
        no: placed.value.no,
        step,
        messageId,
        lang: "ru",
      });
      expect(edit.op).toBe("edit");
      if (edit.op === "edit") expect(edit.messageId).toBe(messageId);
    }
    const steps = await pg.query<{ step: string }>(
      "select step from v4.fulfillment_steps where order_id = $1 order by id",
      [placed.value.id],
    );
    expect(steps.rows.map((r) => r.step)).toEqual(["accepted", "working", "ready", "handed"]);
  });

  it("дата не раньше срока, зона с комиссией — кнопка, адрес — одно сообщение", async () => {
    const bouquet = await product({ title: "Торт", kind: "file", price: 5000, track: true });
    await pg.query("update v4.products set lead_days = 5 where id = $1", [bouquet]);
    await moveStock(db(), {
      botId: A,
      productId: bouquet,
      delta: 1,
      reason: "receipt",
      externalRef: "cake-in",
      by: "seller",
    });
    const placed = await placeOrder(db(), {
      botId: A,
      buyerId: await buyer(),
      country: "KZ",
      productIds: [bouquet],
      by: "bot",
    });
    if (!placed.ok) throw new Error(placed.code);
    const early = await localDate(1);
    const ready = await localDate(5);
    await expect(
      db().call("set_fulfillment", {
        p_bot_id: A,
        p_order_id: placed.value.id,
        p_on: early,
        p_zone: "center",
        p_address: "Абая 1",
        p_flower: null,
      }),
    ).rejects.toThrow(/date_early/);
    const flower = {
      urgency: "later",
      slot: "evening",
      recipient: "Маме",
      card: "С днём рождения",
      photo: "folder/cake.jpg",
    };
    const saved = await db().call("set_fulfillment", {
      p_bot_id: A,
      p_order_id: placed.value.id,
      p_on: ready,
      p_zone: "center",
      p_address: "Абая 1",
      p_flower: flower,
    });
    expect(saved[0]?.set_fulfillment).toBe(true);
    const row = await pg.query<{ flower: typeof flower; fulfill_address: string }>(
      "select flower, fulfill_address from v4.orders where id = $1",
      [placed.value.id],
    );
    expect(row.rows[0]!.flower).toMatchObject(flower);
    expect(row.rows[0]!.fulfill_address).toBe("Абая 1");
    const photo = flowerCard({
      recipient: flower.recipient,
      card: flower.card,
      photo: true,
      lang: "ru",
    });
    expect(photo.text).toContain("Маме");
    expect(photo.text).toContain("С днём рождения");
    expect(photo.text).toContain("Фото");
    expect(photo.buttons.map((b) => b.data)).toEqual(["flower:yes", "flower:no"]);

    const name = { ru: "Центр", kk: "Орталық", en: "Center", uz: "Markaz" };
    const labels = {
      ru: zoneButton({ id: "center", name, feeMinor: 150000, currency: "KZT", lang: "ru" }).label,
      kk: zoneButton({ id: "center", name, feeMinor: 150000, currency: "KZT", lang: "kk" }).label,
      en: zoneButton({ id: "center", name, feeMinor: 150000, currency: "KZT", lang: "en" }).label,
      uz: zoneButton({ id: "center", name, feeMinor: 150000, currency: "KZT", lang: "uz" }).label,
    };
    const shop = {
      physical: true,
      flowers: false,
      countries: [
        {
          id: "KZ",
          label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" },
        },
      ],
      payMethods: [
        {
          id: "cod",
          label: { ru: "При получении", kk: "Алғанда", en: "On delivery", uz: "Olganda" },
        },
      ],
      zones: [{ id: "center", label: labels }],
      dates: [early, ready],
      minDate: ready,
    };
    let view = pressCheckout(emptyDraft(), "lang:ru", shop);
    view = pressCheckout(view.draft, "country:KZ", shop);
    expect(view.card.buttons.some((b) => b.label === "При получении")).toBe(true);
    view = pressCheckout(view.draft, "pay:cod", shop);
    view = pressCheckout(view.draft, "get:delivery", shop);
    view = pressCheckout(view.draft, `date:${ready}`, shop);
    expect(view.card.buttons.some((b) => b.data === `date:${early}`)).toBe(false);
    expect(view.card.buttons.some((b) => b.label.includes("1500.00 KZT"))).toBe(true);
    view = pressCheckout(view.draft, "zone:center", shop);
    expect(view.needText).toBe(true);
    expect(view.card.text).toContain("одним сообщением");
    expect(view.card.buttons.some((b) => b.data.startsWith("address:"))).toBe(false);
    view = typeCheckout(view.draft, "Абая 1, открытка маме", shop);
    expect(view.draft.address).toBe("Абая 1, открытка маме");
    expect(checkoutView(view.draft, shop).done).toBe(false);
    view = typeCheckout(view.draft, "+7 701 000 00 00", shop);
    expect(checkoutView(view.draft, shop).done).toBe(true);
  });

  it("цифровой и физический товар в одной корзине не собираются", async () => {
    const file = await product({ title: "Файл", kind: "file", price: 1000 });
    const thing = await product({ title: "Коробка", kind: "file", price: 1000, track: true });
    const who = await buyer();
    const mixed = await placeOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [file, thing],
      by: "bot",
    });
    expect(mixed.ok).toBe(false);
    if (!mixed.ok) expect(mixed.code).toBe("mixed_cart");
    const orders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where buyer_id = $1",
      [who],
    );
    expect(orders.rows[0]!.n).toBe(0);
    const cake = (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, title, kind, base_price_minor, track_stock, physical, lead_days)
         values ($1, 'Торт на заказ', 'file', 5000, false, true, 3) returning id`,
        [A],
      )
    ).rows[0]!.id;
    const who2 = await buyer();
    const withFile = await placeOrder(db(), {
      botId: A,
      buyerId: who2,
      country: "KZ",
      productIds: [file, cake],
      by: "bot",
    });
    expect(withFile.ok).toBe(false);
    if (!withFile.ok) expect(withFile.code).toBe("mixed_cart");
    const alone = await placeOrder(db(), {
      botId: A,
      buyerId: who2,
      country: "KZ",
      productIds: [cake],
      by: "bot",
    });
    if (!alone.ok) throw new Error(alone.code);
    await expect(
      db().call("set_fulfillment", {
        p_bot_id: A,
        p_order_id: alone.value.id,
        p_on: await localDate(1),
        p_zone: "center",
        p_address: "Абая 1",
        p_flower: null,
      }),
    ).rejects.toThrow(/date_early/);
  });

  it("задаток остаётся частичной оплатой и карточка не говорит, что оплачено", async () => {
    const file = await product({ title: "Папка", kind: "file", price: 10000 });
    const who = await buyer();
    const order = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [file],
      by: "bot",
    });
    if (!order.ok) throw new Error(order.code);
    const pay = await recordPayment(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 3000,
      currency: "KZT",
      method: "transfer",
      externalRef: "deposit-1",
      by: "seller",
    });
    if (!pay.ok) throw new Error(pay.code);
    const ledger = await pg.query<{ amount_minor: number }>(
      "select amount_minor from v4.ledger where order_id = $1 and kind = 'payment'",
      [order.value.id],
    );
    expect(Number(ledger.rows[0]!.amount_minor)).toBe(3000);
    for (const lang of CARD_LANGS) {
      const card = partialOrderCard({
        no: order.value.no,
        paidMinor: 3000,
        dueMinor: 7000,
        currency: "KZT",
        lang,
      });
      expect(card.text).not.toMatch(/Оплачено|Төленді|^Paid|To'landi/);
      expect(card.text).toMatch(/Задаток|Алдын ала төлем|Deposit|Oldindan to'lov/);
    }
  });

  it("напоминание за сутки — одна карточка, второй прогон её не повторяет", async () => {
    const due = await localDate(1);
    const who = await buyer();
    const orderId = (
      await pg.query<{ id: string }>(
        `insert into v4.orders (bot_id, buyer_id, no, currency, subtotal_minor, total_minor, status, fulfill_on, created_by)
         values ($1, $2, 88001, 'KZT', 100, 100, 'open', $3, 'bot') returning id`,
        [A, who, due],
      )
    ).rows[0]!.id;
    const first = await db().call("remind_physical", { p_bot_id: A });
    const second = await db().call("remind_physical", { p_bot_id: A });
    expect(Number(first[0]?.remind_physical)).toBeGreaterThan(0);
    expect(Number(second[0]?.remind_physical)).toBe(0);
    const notes = await pg.query<{ params: { on: string } }>(
      "select params from v4.notifications where bot_id = $1 and kind = 'fulfill_remind' and audience = 'buyer' and order_id = $2",
      [A, orderId],
    );
    expect(notes.rows).toHaveLength(1);
    const card = remindCard({ on: String(notes.rows[0]!.params.on).slice(0, 10), orderId });
    expect(card.buttons).toHaveLength(1);
    expect(card.text).toContain("Напоминание");
    expect(card.text).toContain(due);
  });

  it("склад принимает приход, списание и инвентаризацию и показывает залежавшееся", async () => {
    const box = await product({ title: "Короб", kind: "file", price: 1000, track: true });
    const inn = await moveStock(db(), {
      botId: A,
      productId: box,
      delta: 4,
      reason: "receipt",
      externalRef: "wh-in",
      by: "seller",
    });
    if (!inn.ok) throw new Error(inn.code);
    const off = await moveStock(db(), {
      botId: A,
      productId: box,
      delta: -1,
      reason: "writeoff",
      externalRef: "wh-off",
      by: "seller",
    });
    if (!off.ok) throw new Error(off.code);
    const counted = await stocktake(db(), {
      botId: A,
      productId: box,
      target: 5,
      externalRef: "wh-count",
      by: "seller",
    });
    if (!counted.ok) throw new Error(counted.code);
    expect(counted.value).toBe(5);
    const moves = await pg.query<{ reason: string }>(
      "select reason from v4.stock_moves where product_id = $1 order by id",
      [box],
    );
    expect(moves.rows.map((r) => r.reason)).toEqual(["receipt", "writeoff", "stocktake"]);
    expect(warehouseLine(moves.rows, "ru")).toBe("Приход\nСписание\nИнвентаризация");
    await pg.query(
      "update v4.stock_moves set created_at = now() - interval '40 days' where product_id = $1",
      [box],
    );
    const before = await pg.query<{ t: string }>("select (now() - interval '30 days')::text t");
    const stale = await db().call("stale_stock", { p_bot_id: A, p_before: before.rows[0]!.t });
    expect(stale.some((r) => r.product_id === box)).toBe(true);
  });

  it("себестоимость не входит в выручку покупателя", async () => {
    const file = await product({ title: "Тетрадь", kind: "file", price: 8000 });
    await pg.query("update v4.products set cost_minor = 12345 where id = $1", [file]);
    const who = await buyer();
    const order = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [file],
      by: "bot",
    });
    if (!order.ok) throw new Error(order.code);
    await recordPayment(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 8000,
      currency: "KZT",
      method: "transfer",
      externalRef: "rev-1",
      by: "seller",
    });
    const paid = await pg.query<{ s: string }>(
      "select coalesce(sum(amount_minor), 0)::text s from v4.ledger where bot_id = $1 and book = 'sales' and kind = 'payment'",
      [A],
    );
    const days = await salesDays(db(), A);
    expect(days.reduce((n, d) => n + d.amountMinor, 0)).toBe(Number(paid.rows[0]!.s));
    const cost = await pg.query<{ cost_minor: number }>(
      "select cost_minor from v4.products where id = $1",
      [file],
    );
    expect(Number(cost.rows[0]!.cost_minor)).toBe(12345);
  });

  it("остаток списывается при заказе и возвращается один раз", async () => {
    const box = await product({ title: "Ваза", kind: "file", price: 4000, track: true });
    await moveStock(db(), {
      botId: A,
      productId: box,
      delta: 2,
      reason: "receipt",
      externalRef: "vase-in",
      by: "seller",
    });
    const placed = await placeOrder(db(), {
      botId: A,
      buyerId: await buyer(),
      country: "KZ",
      productIds: [box],
      by: "bot",
    });
    if (!placed.ok) throw new Error(placed.code);
    const mid = await db().call("stock_on_hand", { p_bot_id: A, p_product_id: box });
    expect(Number(mid[0]?.stock_on_hand)).toBe(1);
    const closed = await closeOrder(db(), {
      botId: A,
      orderId: placed.value.id,
      status: "cancelled",
      reason: "передумал",
      by: "buyer",
    });
    if (!closed.ok) throw new Error(closed.code);
    await closeOrder(db(), {
      botId: A,
      orderId: placed.value.id,
      status: "cancelled",
      reason: "ещё раз",
      by: "buyer",
    });
    const back = await db().call("stock_on_hand", { p_bot_id: A, p_product_id: box });
    expect(Number(back[0]?.stock_on_hand)).toBe(2);
    expect(stockLine(2, "ru")).toBe("Остаток 2");
  });

  it("заканчивается открывает дело, лист ожидания шлёт одну карточку", async () => {
    const rose = await product({ title: "Роза", kind: "file", price: 2000, track: true });
    await moveStock(db(), {
      botId: A,
      productId: rose,
      delta: 2,
      reason: "receipt",
      externalRef: "rose-in",
      by: "seller",
    });
    const sold = await placeOrder(db(), {
      botId: A,
      buyerId: await buyer(),
      country: "KZ",
      productIds: [rose],
      by: "bot",
    });
    if (!sold.ok) throw new Error(sold.code);
    const low = await pg.query<{ detail: { left: number } }>(
      "select detail from v4.cases where bot_id = $1 and kind = 'stock_low' and dedupe_key = $2",
      [A, `product:${rose}:low`],
    );
    expect(low.rows[0]!.detail.left).toBe(1);
    expect(stockLowText(1, "ru")).toBe("Заканчивается\n1");
    expect(stockLowText(1, "uz")).toContain("Tugayapti");

    const lamp = await product({ title: "Лампа", kind: "file", price: 3000, track: true });
    await moveStock(db(), {
      botId: A,
      productId: lamp,
      delta: 1,
      reason: "receipt",
      externalRef: "lamp-in",
      by: "seller",
    });
    const who = await buyer();
    const last = await placeOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [lamp],
      by: "bot",
    });
    if (!last.ok) throw new Error(last.code);
    const joined = await joinWaitlist(db(), { botId: A, productId: lamp, buyerId: who });
    if (!joined.ok) throw new Error(joined.code);
    expect(joined.value).toBe(true);
    await moveStock(db(), {
      botId: A,
      productId: lamp,
      delta: 1,
      reason: "receipt",
      externalRef: "lamp-back",
      by: "seller",
    });
    const again = await db().call("ping_waitlist", { p_bot_id: A });
    expect(Number(again[0]?.ping_waitlist)).toBe(0);
    const notes = await pg.query<{ params: { title: string; product_id: string } }>(
      "select params from v4.notifications where bot_id = $1 and kind = 'waitlist_back'",
      [A],
    );
    expect(notes.rows).toHaveLength(1);
    const card = backInStockCard({
      title: notes.rows[0]!.params.title,
      productId: notes.rows[0]!.params.product_id,
    });
    expect(card.text).toContain("Снова в наличии");
    expect(card.text).toContain("Лампа");
    expect(card.buttons).toHaveLength(1);
    await moveStock(db(), {
      botId: A,
      productId: lamp,
      delta: 1,
      reason: "receipt",
      externalRef: "lamp-back-2",
      by: "seller",
    });
    const ping = await db().call("ping_waitlist", { p_bot_id: A });
    expect(Number(ping[0]?.ping_waitlist)).toBe(1);
    const second = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.notifications where bot_id = $1 and kind = 'waitlist_back'",
      [A],
    );
    expect(second.rows[0]!.n).toBe(2);
    const quiet = await db().call("ping_waitlist", { p_bot_id: A });
    expect(Number(quiet[0]?.ping_waitlist)).toBe(0);
  });

  it("урок впереди закрыт, пока предыдущий не сдан", async () => {
    const course = await product({ title: "Курс прыжок", kind: "club", price: 1000, term: true });
    const first = await addLesson(db(), {
      botId: A,
      productId: course,
      title: "Урок 1",
      position: 1,
    });
    const second = await addLesson(db(), {
      botId: A,
      productId: course,
      title: "Урок 2",
      position: 2,
    });
    if (!first.ok || !second.ok) throw new Error("урок не создался");
    const who = await buyer();
    const order = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [course],
      by: "bot",
    });
    if (!order.ok) throw new Error(order.code);
    const pay = await recordPayment(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 1000,
      currency: "KZT",
      method: "transfer",
      externalRef: "jump-pay",
      by: "seller",
    });
    if (!pay.ok) throw new Error(pay.code);
    await expect(
      db().call("submit_quiz", {
        p_bot_id: A,
        p_buyer_id: who,
        p_lesson_id: second.value,
        p_passed: true,
        p_by: "buyer:a",
      }),
    ).rejects.toThrow(/lesson_locked/);
    const homework = await db().call("submit_homework", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: first.value,
      p_body: "первая",
      p_by: "buyer:a",
    });
    expect(homework[0]?.submit_homework).toBe(second.value);
    const repeat = await db().call("submit_homework", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: first.value,
      p_body: "вторая",
      p_by: "buyer:a",
    });
    expect(repeat[0]?.submit_homework).toBe(second.value);
    const body = await pg.query<{ body: string }>(
      "select body from v4.homework where buyer_id = $1 and lesson_id = $2",
      [who, first.value],
    );
    expect(body.rows[0]!.body).toBe("вторая");
    const passed = await db().call("submit_quiz", {
      p_bot_id: A,
      p_buyer_id: who,
      p_lesson_id: second.value,
      p_passed: true,
      p_by: "buyer:a",
    });
    expect(passed[0]?.submit_quiz).toBeNull();
  });
});

describe("одна карточка урока (17.6)", () => {
  it("второй копии карточки урока нет: ни lessonCard, ни lessonOpen", () => {
    expect("lessonCard" in cards).toBe(false);
    expect("lessonOpen" in school).toBe(false);
  });
});
