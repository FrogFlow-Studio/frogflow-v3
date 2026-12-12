import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildAdminNav, type NavShop } from "@/app/admin/nav-model";
import { AI_GATES, buyerHearsModel, gateOpen } from "@/v4/agent/gates";
import type { CheckoutShop } from "@/v4/channels/checkout-card";
import { emptyMemory, shopTurn, type ShopMemory } from "@/v4/channels/shop-turn";
import { saveFunnel } from "@/v4/channels/funnel";
import { startFunnel } from "@/v4/channels/funnel-start";
import { closeOrder, createOrder, recordPayment, refund } from "@/v4/core/money/money";
import { addLesson, moveStock, placeOrder, saveProduct } from "@/v4/core/platform";
import { readFileSync as readOperatorApi } from "node:fs";
import { deliveryText } from "@/v4/jobs/deliver";
import { createOffer, pressBuy } from "@/v4/seller/offers";
import { TEXTS } from "@/v4/seller/texts";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { orderCard } from "@/v4/channels/card";
import { loadOperatorDesk, operatorPress, unbookedLine } from "@/v4/screens/operator-desk";
import { PANEL_TEXTS } from "@/v4/screens/panel-texts";
import { catalogShelf, channelDesk } from "@/v4/screens/seller-day";
import { accessClosedCard, stockLine } from "@/v4/screens/school-stock";
import { buyerLessons, lessonChatCard } from "@/v4/channels/lessons-chat";

/**
 * Итог недели. Проверки видят строку в базе и текст, который читает
 * покупатель или оператор. Живую базу этот файл не пишет.
 * Подключённое и заготовка названы отдельно: длина списка зелёным не считается.
 */

const A = "a4a4a4a4-0000-4000-8000-000000000061";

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

/** Что уже отвечает в тестах и что остаётся заготовкой. */
/** «Подключено» = доходит до человека: в тесте подставной отправитель получил сообщение. */
export const WEEK_REPORT = {
  connected: [
    "карточка заказа с подписями остатка и переплаты",
    "ключ воронки с номером события",
    "чек хранит байты",
    "стол оператора читает сигналы",
    "вебхук магазина v4 зовёт ход карточки и пишет память",
    "лист заказа на Сегодня",
    "карточка клиента у оператора",
    "пуск воронки из вебхука; пауза в кроне v4 отправляет карточку покупателю (Telegram, Instagram и WhatsApp в окне 24 часов)",
    "рассылка покупателям Telegram: каждому один раз по номеру запуска, тест — подставной отправитель получил",
    "магазин в чате из настроек: страны и оплаты из способов оплаты, выдача, зоны и рабочие даты магазина",
    "кнопка «Отменить заказ» у неоплаченного заказа на 4 языках",
    "первое сообщение без /start запоминается, переписка Zernio записана для крона",
    "дело одной строкой и очередь на экране лидов",
    "остаток в каталоге Сегодня",
    "заказ из вебхука доходит до книги",
    "карточка покупателя, школа и книга оператора на экранах",
    "напоминание и лист ожидания в кроне v4, каналы без токена",
    "школа и склад на экране: ученик, грамота, доступ, движения",
    "гонки памяти и двойной покупки, v2 молчит",
    "золотой диалог через ход вебхука (runShopHook): каталог, товар, оформление, один заказ",
    "золотой диалог через dispatchV4Telegram с настоящим апдейтом: от /start до «оплачено», повтор апдейта не двоит",
    "оплата из карточки: реквизиты, «Я оплатил», чек на проверке, решение продавца доходит до покупателя; «Оплатить» шлюза ссылкой",
    "две ступени Direct: после ответа на сообщение по комментарию — карточка с кнопкой один раз",
    "продавец в боте: подсказка вместо каталога, ответ по делу одной строкой доходит покупателю",
    "уведомления покупателю в Instagram и WhatsApp за окном 24 часов не шлются, продавцу дело",
    "экзамен: на входе сдано 131 из 163 применимых, на выходе применимых «не сдал» нет. Подставной отправитель получил текст и кнопки: карточка статуса в Instagram и WhatsApp правит сообщение с id из ответа Zernio, без id уходит одно новое; повтор события вторую карточку не шлёт; магазин не на v4 в v4.orders не пишет; двойное «Принять» — одна запись книги и «Оплачено» один раз",
  ],
  scaffold: [
    "не проверено: тот же диалог через dispatchV4Zernio с настоящим вебхуком Zernio; выдача кабинета в золотом диалоге",
    "заготовка: живые экзамен, тень, переезд магазина, холст, Telegram Business, поиск @bot и рост Mini App остаются за отдельным да",
  ],
} as const;

/** После недели всё ещё за отдельным «да». */
export const WEEK_HELD = [
  "live_exam",
  "shadow",
  "one_shop",
  "receipt_hint",
  "seller_assistant",
  "night_review",
  "canvas",
  "telegram_business",
  "bot_search",
  "mini_app_growth",
] as const;

/** Что проверяют миграции 028, 029 и 030. На живую базу этот список не пишет. */
export const MIGRATION_CHECKS = [
  {
    file: "migrations/v4/028-peek-offer.sql",
    name: "028",
    sees: "peek_offer",
    means: "посмотреть предложение, не создавая заказ",
  },
  {
    file: "migrations/v4/029-button-shop.sql",
    name: "029",
    sees: "funnels",
    means: "воронка, возврат закрывает доступ, остаток возвращается причиной return",
  },
  {
    file: "migrations/v4/030-order-face.sql",
    name: "030",
    sees: "order_step",
    means: "шаг выдачи на карточке и повтор того же чека не пишет вторую строку",
  },
  {
    file: "migrations/v4/031-product-photo.sql",
    name: "031",
    sees: "product_photo",
    means: "первое фото товара",
  },
  {
    file: "migrations/v4/032-seller-day.sql",
    name: "032",
    sees: "order_sheet",
    means: "лист заказа и карточка покупателя",
  },
  {
    file: "migrations/v4/033-school-stock.sql",
    name: "033",
    sees: "submit_homework",
    means: "уроки, склад и лист ожидания",
  },
  {
    file: "migrations/v4/034-operator-desk.sql",
    name: "034",
    sees: "operator_desk",
    means: "стол оператора читает сигналы",
  },
  {
    file: "migrations/v4/035-compass.sql",
    name: "035",
    sees: "money_by_currency",
    means: "физический товар, чек с байтами, деньги по валютам",
  },
  {
    file: "migrations/v4/036-shop-memory.sql",
    name: "036",
    sees: "save_shop_memory",
    means: "память карточки на канале покупателя, запись по номеру версии",
  },
  {
    file: "migrations/v4/037-funnel-wait.sql",
    name: "037",
    sees: "claim_funnel_waits",
    means: "пауза воронки: крон забирает подошедшее и шлёт карточку один раз",
  },
  {
    file: "migrations/v4/038-find-buyer.sql",
    name: "038",
    sees: "find_buyer",
    means: "покупатель по каналу, без новой строки",
  },
] as const;

let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

function hold(turn: { memory: ShopMemory; delivery: { op: string } | null }): ShopMemory {
  if (turn.delivery?.op === "send") return { ...turn.memory, messageId: "m1" };
  return turn.memory;
}

function textOf(turn: { delivery: { op: string; card?: { text: string } } | null }): string {
  const d = turn.delivery;
  return d && "card" in d && d.card ? d.card.text : "";
}

async function buyer(): Promise<string> {
  const row = await pg.query<{ id: string }>(
    "insert into v4.buyers (bot_id, language, country) values ($1, 'ru', 'KZ') returning id",
    [A],
  );
  return row.rows[0]!.id;
}

describe("проверка недели", () => {
  it("золотой диалог: каталог, товар, оплата, выдача, один заказ", async () => {
    const folder = await saveProduct(db(), {
      botId: A,
      title: "Папка",
      kind: "file",
      priceMinor: 5_000,
      description: "листы",
    });
    const book = await saveProduct(db(), {
      botId: A,
      title: "Тетрадь",
      kind: "file",
      priceMinor: 10_000,
      description: "клетка",
    });
    if (!folder.ok || !book.ok) throw new Error("товар");
    let memory = emptyMemory();
    const opened = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "week",
      shop,
      memory,
      tap: { kind: "start" },
    });
    expect(textOf(opened).startsWith("1/")).toBe(true);
    expect(textOf(opened)).toContain("Папка");
    memory = hold(opened);
    const product = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "week",
      shop,
      memory,
      tap: { kind: "button", data: `open:${book.value}` },
    });
    const card = product.delivery?.op === "edit" ? product.delivery.card : null;
    expect(card?.text).toContain("100.00 KZT");
    expect(card?.buttons.map((b) => b.label)).toContain("Купить");
    const offer = card?.buttons.find((b) => b.data.startsWith("offer:"))?.data ?? "";
    expect(offer.startsWith("offer:")).toBe(true);
    memory = product.memory;
    let step = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "week",
      shop,
      memory,
      tap: { kind: "button", data: offer },
    });
    // Одно сообщение: товар и сумма над первым шагом оформления.
    expect(textOf(step)).toMatch(/^.+ — \d+\.\d{2} [A-Z]{3}\n\nЯзык$/);
    for (const data of ["lang:ru", "country:KZ", "pay:kaspi"]) {
      step = await shopTurn(db(), {
        botId: A,
        channel: "telegram",
        chatId: "week",
        shop,
        memory: step.memory,
        tap: { kind: "button", data },
      });
    }
    expect(textOf(step)).toContain("Не оплачено");
    expect(textOf(step)).not.toContain("Оплачено");
    const orderId = step.memory.orderId;
    expect(orderId).toBeTruthy();
    const paid = await recordPayment(db(), {
      botId: A,
      orderId: orderId!,
      amountMinor: 10_000,
      currency: "KZT",
      method: "kaspi",
      externalRef: "week-pay",
      by: "gateway",
    });
    if (!paid.ok) throw new Error(paid.code);
    expect(paid.value.becamePaid).toBe(true);
    const orders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1 and id = $2",
      [A, orderId],
    );
    const access = await pg.query<{ title: string }>(
      `select p.title from v4.access a join v4.products p on p.id = a.product_id
        where a.order_id = $1 and a.status = 'active'`,
      [orderId],
    );
    const jobs = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.jobs where bot_id = $1 and kind = 'deliver' and payload->>'access_id' in (select id::text from v4.access where order_id = $2)",
      [A, orderId],
    );
    expect(orders.rows[0]!.n).toBe(1);
    expect(access.rows.map((r) => r.title)).toEqual(["Тетрадь"]);
    expect(jobs.rows[0]!.n).toBe(1);
    const said = deliveryText("ru", "file", {
      title: "Тетрадь",
      url: "https://shop.test/c",
      until: null,
    });
    expect(said).toContain("Тетрадь");
    expect(said).toContain("Спасибо за покупку");
  });

  it("гонка двойного «Купить»: одна строка заказа", async () => {
    const id = await saveProduct(db(), {
      botId: A,
      title: "Ручка",
      kind: "file",
      priceMinor: 1_000,
      description: "синяя",
    });
    if (!id.ok) throw new Error(id.code);
    const who = await buyer();
    const made = await createOffer(db(), {
      botId: A,
      buyerId: who,
      productIds: [id.value],
      mode: "live",
    });
    if (!made.ok) throw new Error(made.reason);
    const [a, b] = await Promise.all([
      pressBuy(db(), { botId: A, buyerId: who, offerId: made.offer.offerId }),
      pressBuy(db(), { botId: A, buyerId: who, offerId: made.offer.offerId }),
    ]);
    expect(a.kind).toBe("order");
    expect(b.kind).toBe("order");
    if (a.kind === "order" && b.kind === "order") expect(a.orderId).toBe(b.orderId);
    const rows = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1 and buyer_id = $2",
      [A, who],
    );
    expect(rows.rows[0]!.n).toBe(1);
  });

  it("два прогона воронки: одна отправка", async () => {
    const id = await saveProduct(db(), {
      botId: A,
      title: "Линейка",
      kind: "file",
      priceMinor: 2_000,
      description: "20 см",
    });
    if (!id.ok) throw new Error(id.code);
    const saved = await saveFunnel(db(), {
      botId: A,
      name: "Старт недели",
      triggerKind: "keyword",
      triggerValue: "линейка",
      steps: [{ kind: "card", payload: { productId: id.value } }],
    });
    const first = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "funnel-week",
      triggerKind: "keyword",
      triggerValue: "линейка",
      windowOpen: true,
      eventId: "funnel-week",
    });
    const second = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "funnel-week",
      triggerKind: "keyword",
      triggerValue: "линейка",
      windowOpen: true,
      eventId: "funnel-week",
    });
    const card = first.delivery?.op === "send" ? first.delivery.card : null;
    expect(card?.text).toContain("Линейка");
    expect(card?.buttons.map((b) => b.label)).toContain("Купить");
    expect(second.repeat).toBe(true);
    expect(second.delivery).toBeNull();
    const sends = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.funnel_sends where bot_id = $1 and funnel_id = $2",
      [A, saved.id],
    );
    expect(sends.rows[0]!.n).toBe(1);
    const third = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "funnel-week",
      triggerKind: "keyword",
      triggerValue: "линейка",
      windowOpen: true,
      eventId: "funnel-week-2",
    });
    expect(third.repeat).toBe(false);
    expect(third.delivery?.op === "send" && third.delivery.card.text).toContain("Линейка");
    const again = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.funnel_sends where bot_id = $1 and funnel_id = $2",
      [A, saved.id],
    );
    expect(again.rows[0]!.n).toBe(2);
  });

  it("поздний платёж по отменённому заказу: дело есть, выдачи нет", async () => {
    const id = await saveProduct(db(), {
      botId: A,
      title: "Стикер",
      kind: "file",
      priceMinor: 3_000,
      description: "набор",
    });
    if (!id.ok) throw new Error(id.code);
    const who = await buyer();
    const made = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [id.value],
      by: "bot",
    });
    if (!made.ok) throw new Error(made.code);
    const closed = await closeOrder(db(), {
      botId: A,
      orderId: made.value.id,
      status: "cancelled",
      reason: "передумал",
      by: "buyer",
    });
    expect(closed.ok).toBe(true);
    const late = await recordPayment(db(), {
      botId: A,
      orderId: made.value.id,
      amountMinor: 3_000,
      currency: "KZT",
      method: "kaspi",
      externalRef: "week-late",
      by: "gateway",
    });
    if (!late.ok) throw new Error(late.code);
    const cases = await pg.query<{ n: number; no: number }>(
      `select count(*)::int n, max(o.no) no from v4.cases c
        join v4.orders o on o.id = c.order_id
       where c.order_id = $1 and c.kind = 'payment_on_closed' and c.status = 'open'`,
      [made.value.id],
    );
    const access = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.access where order_id = $1",
      [made.value.id],
    );
    const jobs = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.jobs where kind = 'deliver' and payload->>'access_id' in (select id::text from v4.access where order_id = $1)",
      [made.value.id],
    );
    expect(cases.rows[0]!.n).toBe(1);
    expect(access.rows[0]!.n).toBe(0);
    expect(jobs.rows[0]!.n).toBe(0);
    expect(unbookedLine(cases.rows[0]!.no)).toContain("Оплата не легла в книгу");
  });

  it("меню v4 и сохранённые адреса v3", () => {
    const base = {
      role: "owner" as const,
      vertical: "confectionery" as const,
      modules: { dashboard: true, broadcasts: true },
      ticketsOpen: 0,
      homeworkWaiting: 0,
      undelivered: 0,
    };
    const v3 = buildAdminNav(base satisfies NavShop);
    const v4 = buildAdminNav({ ...base, platform: "v4" });
    expect(v4.overview.to).toBe("/admin/v4-today");
    expect(v3.overview.to).toBe("/admin");
    const kept = v3.groups.flatMap((g) => g.items.map((i) => i.to));
    for (const path of ["/admin/orders", "/admin/products", "/admin/customers", "/admin/settings"])
      expect(kept, path).toContain(path);
    expect(kept).not.toContain("/admin/v4-today");
  });

  it("карточка урока после оплаты и гашение доступа после возврата", async () => {
    const course = await saveProduct(db(), {
      botId: A,
      title: "Курс",
      kind: "club",
      priceMinor: 8_000,
      description: "урок",
    });
    if (!course.ok) throw new Error(course.code);
    await pg.query("update v4.products set term = interval '30 days' where id = $1", [
      course.value,
    ]);
    const lesson = await addLesson(db(), {
      botId: A,
      productId: course.value,
      title: "Первый урок",
      position: 1,
    });
    if (!lesson.ok) throw new Error(lesson.code);
    const who = await buyer();
    const order = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [course.value],
      by: "bot",
    });
    if (!order.ok) throw new Error(order.code);
    const pay = await recordPayment(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 8_000,
      currency: "KZT",
      method: "transfer",
      externalRef: "week-course",
      by: "seller",
    });
    if (!pay.ok) throw new Error(pay.code);
    const [mine] = await buyerLessons(db(), A, who);
    const open = lessonChatCard(mine!, "ru", "telegram");
    expect(open.text.startsWith("Урок открыт")).toBe(true);
    expect(open.buttons.map((b) => b.data)).toContain(`ldone:${lesson.value}`);
    const active = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.access where order_id = $1 and status = 'active'",
      [order.value.id],
    );
    expect(active.rows[0]!.n).toBe(1);
    const gone = await refund(db(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 8_000,
      reason: "возврат курса",
      externalRef: "week-refund",
      by: "seller",
    });
    if (!gone.ok) throw new Error(gone.code);
    const access = await pg.query<{ status: string }>(
      "select status from v4.access where order_id = $1",
      [order.value.id],
    );
    expect(access.rows.map((r) => r.status)).toEqual(["revoked"]);
    expect(accessClosedCard("ru").text).toBe("Доступ закрыт");
  });

  it("отмена физического заказа возвращает одну единицу остатка", async () => {
    const box = await saveProduct(db(), {
      botId: A,
      title: "Ваза",
      kind: "file",
      priceMinor: 4_000,
      description: "стекло",
      trackStock: true,
    });
    if (!box.ok) throw new Error(box.code);
    await moveStock(db(), {
      botId: A,
      productId: box.value,
      delta: 1,
      reason: "receipt",
      externalRef: "week-vase",
      by: "seller",
    });
    const placed = await placeOrder(db(), {
      botId: A,
      buyerId: await buyer(),
      country: "KZ",
      productIds: [box.value],
      by: "bot",
    });
    if (!placed.ok) throw new Error(placed.code);
    const mid = await svc().call("stock_on_hand", { p_bot_id: A, p_product_id: box.value });
    expect(Number(mid[0]?.stock_on_hand)).toBe(0);
    const closed = await closeOrder(db(), {
      botId: A,
      orderId: placed.value.id,
      status: "cancelled",
      reason: "передумал",
      by: "buyer",
    });
    if (!closed.ok) throw new Error(closed.code);
    const back = await svc().call("stock_on_hand", { p_bot_id: A, p_product_id: box.value });
    expect(Number(back[0]?.stock_on_hand)).toBe(1);
    expect(stockLine(1, "ru")).toBe("Остаток 1");
    const returns = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.stock_moves where product_id = $1 and reason = 'return'",
      [box.value],
    );
    expect(returns.rows[0]!.n).toBe(1);
  });

  it("внимание читает дело и не пишет оплату", async () => {
    const desk = await loadOperatorDesk(svc());
    const hit = desk.unbooked.find((c) => c.botId === A);
    expect(hit).toBeTruthy();
    expect(unbookedLine(hit?.orderNo ?? null)).toContain("Оплата не легла в книгу");
    const before = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.order_events where bot_id = $1 and kind = 'paid'",
      [A],
    );
    const refused = await operatorPress(svc(), { action: "mark_paid", botId: A, by: "operator" });
    expect(refused.wrotePaid).toBe(false);
    expect(refused.ok).toBe(false);
    const after = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.order_events where bot_id = $1 and kind = 'paid'",
      [A],
    );
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
  });

  it("новые строки покупателя и продавца на четырёх языках", () => {
    const langs = ["ru", "kk", "en", "uz"] as const;
    const walk = (value: unknown, path: string) => {
      if (!value || typeof value !== "object") return;
      const row = value as Record<string, unknown>;
      if (langs.every((l) => typeof row[l] === "string")) {
        for (const l of langs)
          expect(String(row[l]).trim().length, `${path}.${l}`).toBeGreaterThan(0);
        expect(row.kk, path).not.toBe(row.en);
        return;
      }
      for (const [k, child] of Object.entries(row)) walk(child, `${path}.${k}`);
    };
    walk(TEXTS, "buyer");
    walk(PANEL_TEXTS, "seller");
    for (const lang of langs) {
      const card = orderCard({
        no: 1,
        state: "partial",
        paidMinor: 100,
        dueMinor: 50,
        currency: "KZT",
        lang,
      });
      expect(card.text.length, lang).toBeGreaterThan(8);
      const shelf = catalogShelf({
        title: "Полка",
        priceMinor: 100,
        currency: "KZT",
        lang,
        photo: false,
        productId: "11111111-1111-4111-8111-111111111111",
        shopBase: "https://shop.test/s/palette",
      });
      expect(shelf, lang).toContain(
        lang === "ru" ? "Открыть" : lang === "kk" ? "Ашу" : lang === "en" ? "Open" : "Ochish",
      );
      const posts = channelDesk("https://shop.test/s/palette", lang);
      expect(posts, lang).toContain(
        lang === "ru" ? "посты" : lang === "kk" ? "жазбалар" : lang === "en" ? "posts" : "postlar",
      );
      expect(stockLine(1, lang).length, lang).toBeGreaterThan(3);
    }
  });

  it("новые серверные функции админки начинают с роли", () => {
    for (const file of [
      "src/app/admin/v4-today.functions.ts",
      "src/app/admin/v4-seller.functions.ts",
      "src/app/admin/v4-funnels.functions.ts",
      "src/app/admin/v4-buyer.functions.ts",
      "src/app/admin/v4-school.functions.ts",
    ]) {
      const src = readFileSync(file, "utf8");
      const parts = src.split(/^export const (\w+) = createServerFn/m);
      expect(parts.length, file).toBeGreaterThan(1);
      for (let i = 1; i < parts.length; i += 2) {
        const name = parts[i]!;
        const body = parts[i + 1]!.split(/^export const /m)[0]!;
        expect(body, `${file}:${name}`).toMatch(/requireAdmin(?:Role|Module)?\(/);
      }
    }
    const operator = readFileSync("src/app/operator/v4-attention.functions.ts", "utf8");
    expect(operator).toMatch(/requireOperator\(\)/);
    const client = readFileSync("src/app/operator/v4-client.functions.ts", "utf8");
    expect(client).toMatch(/requireOperator\(\)/);
    expect(client).not.toContain("mark_paid");
    expect(client).not.toContain("served_by =");
    const security = readFileSync("docs/SECURITY-PUBLIC.md", "utf8");
    for (const name of ["shopOrderFn", "shopPayLaneFn", "storeOfferPeekFn"])
      expect(security, name).toContain(name);
  });

  it("028–038: что проверяют, на живую базу тест не пишет", async () => {
    for (const row of MIGRATION_CHECKS) {
      const sql = readFileSync(row.file, "utf8");
      expect(sql, row.name).toContain("-- Проверка");
      expect(sql, row.name).toContain(row.sees);
      expect(sql, row.name).not.toMatch(/\bpublic\./);
    }
    const fns = await pg.query<{ n: number }>(
      `select count(distinct proname)::int n from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'v4' and proname in ('peek_offer', 'order_step', 'receipt_seen')`,
    );
    const tables = await pg.query<{ n: number }>(
      `select count(*)::int n from information_schema.tables
        where table_schema = 'v4' and table_name in ('funnels', 'funnel_steps', 'funnel_sends')`,
    );
    expect(fns.rows[0]!.n).toBe(3);
    expect(tables.rows[0]!.n).toBe(3);
    expect(MIGRATION_CHECKS.map((r) => r.means).join(" ")).toContain("не создавая заказ");
  });

  it("итог называет подключённое и заготовку, выключенное остаётся выключенным", () => {
    expect(WEEK_REPORT.connected.length).toBeGreaterThan(0);
    expect(WEEK_REPORT.scaffold.join(" ")).toContain("заготовка");
    const telegram = readFileSync("src/routes/api/telegram.$botId.ts", "utf8");
    expect(telegram).not.toContain("shopTurn");
    expect(telegram).not.toContain("startFunnel");
    expect(readFileSync("src/v4/channels/dispatch.server.ts", "utf8")).toContain("runShopHook");
    for (const id of ["live_exam", "shadow", "seller_assistant"] as const) {
      expect(gateOpen(id, {})).toBe(false);
    }
    expect(WEEK_HELD).toEqual([
      "live_exam",
      "shadow",
      "one_shop",
      "receipt_hint",
      "seller_assistant",
      "night_review",
      "canvas",
      "telegram_business",
      "bot_search",
      "mini_app_growth",
    ]);
  });

  it("ни один магазин не получил served_by v4 , кроны v4 в расписании", () => {
    const vercel = readFileSync("vercel.json", "utf8");
    const git = JSON.parse(vercel).git.deploymentEnabled as Record<string, boolean>;
    expect(git["**"]).toBe(false);
    expect(git.master).toBe(true);
    expect(git.v4).toBe(false);
    // Кроны v4 в расписании: без магазинов served_by = "v4" они в базу не ходят (runV4Cron).
    const v4Crons = (JSON.parse(vercel).crons as { path: string }[])
      .map((c) => c.path)
      .filter((p) => p.startsWith("/api/v4/cron/"))
      .map((p) => p.slice("/api/v4/cron/".length))
      .sort();
    // comments не по расписанию: в Direct по комментарию пишет Zernio (решение 06.12).
    // inbox — добор пропущенных вебхуков Zernio (5.9), только магазинам v4.
    expect(v4Crons).toEqual([
      "inbox",
      "jobs",
      "morning",
      "notify-digest",
      "notify-now",
      "tick",
      "vip-count",
    ]);
    expect(vercel).toContain('"/api/cron/broadcast"');
    expect(readOperatorApi("src/routes/api/operator/bots.ts", "utf8")).toContain(
      'served_by: z.enum(["v1", "v2"])',
    );
    const bots = readFileSync("src/routes/api/operator/bots.ts", "utf8");
    expect(bots).toContain('z.enum(["v1", "v2"])');
  });

  it("модель покупателю не отвечала: флажок выключен, экзамен, тень и помощник не запускались", async () => {
    expect(buyerHearsModel(null)).toBe(false);
    expect(buyerHearsModel({})).toBe(false);
    expect(AI_GATES.filter((g) => g.buyerHears).map((g) => g.id)).toEqual(["one_shop"]);
    for (const g of AI_GATES) expect(gateOpen(g.id, {}), g.id).toBe(false);
    const heard = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.messages where bot_id = $1 and source = 'model'",
      [A],
    );
    expect(heard.rows[0]!.n).toBe(0);
    for (const f of [
      "src/v4/channels/shop-turn.ts",
      "src/v4/channels/card.ts",
      "src/v4/channels/funnel.ts",
    ]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toContain("anthropic");
      expect(src, f).not.toContain("agent/run");
    }
  });
});
