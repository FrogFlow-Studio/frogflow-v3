import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openCase } from "../core/cases/cases";
import { closeOrder, createOrder, recordPayment } from "../core/money/money";
import { recordPlatformPayment } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import {
  caseButtons,
  channelLine,
  clientCard,
  deliveryLine,
  healthLinks,
  loadOperatorDesk,
  moneyBoard,
  operatorPress,
  preflightLine,
  silenceLine,
  splitQueueCases,
  unbookedLine,
  walletLine,
} from "./operator-desk";

/**
 * Суббота: стол оператора. Строка в базе и текст, который видит оператор.
 * Кнопка оператора не пишет «оплачено» и не ставит флаг v4.
 */

const A = "ffffffff-0000-4000-8000-000000000046";
const B = "ffffffff-0000-4000-8000-000000000047";
let pg: PGlite;
const svc = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
  await pg.query(
    `insert into v4.products (bot_id, title, kind, base_price_minor, description)
     values ($1, 'Папка', 'file', 4000, 'тетрадь')`,
    [A],
  );
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KZ', 'KZT', 'реквизиты')`,
    [A],
  );
}, 60_000);
afterAll(async () => pg.close());

async function buyer(): Promise<string> {
  const row = await pg.query<{ id: string }>(
    "insert into v4.buyers (bot_id, language) values ($1, 'ru') returning id",
    [A],
  );
  return row.rows[0]!.id;
}

async function paidCount(orderId?: string): Promise<number> {
  const row = await pg.query<{ n: number }>(
    orderId
      ? "select count(*)::int n from v4.order_events where order_id = $1 and kind = 'paid'"
      : "select count(*)::int n from v4.order_events where kind = 'paid'",
    orderId ? [orderId] : [],
  );
  return row.rows[0]!.n;
}

describe("стол оператора", () => {
  it("оплата не легла в книгу видна на столе, кнопка оператора не пишет paid", async () => {
    const product = await pg.query<{ id: string }>("select id from v4.products where bot_id = $1", [
      A,
    ]);
    const who = await buyer();
    const order = await createOrder(svc(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [product.rows[0]!.id],
      by: "bot",
    });
    if (!order.ok) throw new Error(order.code);
    const closed = await closeOrder(svc(), {
      botId: A,
      orderId: order.value.id,
      status: "cancelled",
      reason: "отмена",
      by: "buyer",
    });
    if (!closed.ok) throw new Error(closed.code);
    const pay = await recordPayment(svc(), {
      botId: A,
      orderId: order.value.id,
      amountMinor: 4000,
      currency: "KZT",
      method: "transfer",
      externalRef: "late-1",
      by: "gateway",
    });
    if (!pay.ok) throw new Error(pay.code);
    const row = await pg.query<{ id: string }>(
      "select id from v4.cases where order_id = $1 and kind = 'payment_on_closed' and status = 'open'",
      [order.value.id],
    );
    expect(row.rows).toHaveLength(1);
    const paidBefore = await paidCount(order.value.id);
    const desk = await loadOperatorDesk(svc());
    const hit = desk.unbooked.find((c) => c.id === row.rows[0]!.id);
    expect(hit).toBeTruthy();
    expect(unbookedLine(hit?.orderNo ?? null)).toContain("Оплата не легла в книгу");
    const buttons = caseButtons();
    expect(Object.values(buttons)).toEqual(["Открыть магазин", "Закрыть"]);
    expect(Object.values(buttons).join(" ")).not.toMatch(/Оплачено/);
    const refused = await operatorPress(svc(), {
      action: "mark_paid",
      botId: A,
      caseId: row.rows[0]!.id,
      by: "operator",
    });
    expect(refused.ok).toBe(false);
    expect(refused.wrotePaid).toBe(false);
    expect(await paidCount(order.value.id)).toBe(paidBefore);
    const opened = await operatorPress(svc(), { action: "open_shop", botId: B, by: "operator" });
    expect(opened.href).toBe(`/operator/clients/${B}`);
    expect(await paidCount(order.value.id)).toBe(paidBefore);
    const other = clientCard({
      botId: B,
      name: "Чужой",
      niche: "цветы",
      modules: ["warehouse"],
      tokenSet: true,
      channels: ["telegram"],
      team: ["анна"],
      note: "не трогать",
      paused: false,
      servedBy: "v2",
    });
    expect(other).toContain("served_by v2");
    expect(other).not.toContain("served_by v4");
    const done = await operatorPress(svc(), {
      action: "close",
      botId: A,
      caseId: row.rows[0]!.id,
      by: "operator",
    });
    expect(done.ok).toBe(false);
    expect(done.wrotePaid).toBe(false);
    expect(await paidCount(order.value.id)).toBe(paidBefore);
    const after = await loadOperatorDesk(svc());
    expect(after.unbooked.some((c) => c.id === row.rows[0]!.id)).toBe(true);
    const still = await pg.query<{ status: string }>("select status from v4.cases where id = $1", [
      row.rows[0]!.id,
    ]);
    expect(still.rows[0]!.status).toBe("open");
  });

  it("тишина, пустой кошелёк, молчащий канал, предполёт и выдача читаются с текстами", async () => {
    const who = await buyer();
    await pg.query(
      `insert into v4.messages (bot_id, buyer_id, channel, direction, author, text, created_at)
       values ($1, $2, 'telegram', 'in', 'buyer', 'алло', now() - interval '11 minutes')`,
      [A, who],
    );
    const swept = await svc().call("sweep_unanswered", {});
    expect(Number(swept[0]?.sweep_unanswered)).toBeGreaterThan(0);
    const silence = await pg.query<{ id: string; created_at: Date }>(
      "select id, created_at from v4.cases where bot_id = $1 and kind = 'handoff' and dedupe_key like 'unanswered:%'",
      [A],
    );
    expect(silence.rows.length).toBeGreaterThan(0);
    await pg.query(
      "insert into v4.ai_wallet (bot_id, balance_micro_usd, empty_at) values ($1, 0, now()), ($2, 0, null)",
      [A, B],
    );
    const model = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.messages where bot_id = $1 and source = 'model'",
      [A],
    );
    expect(model.rows[0]!.n).toBe(0);
    const channel = await openCase(svc(), {
      botId: A,
      kind: "channel_down",
      dedupeKey: "telegram",
      by: "watch",
    });
    if (!channel.ok) throw new Error(channel.code);
    const missed = await openCase(svc(), {
      botId: A,
      kind: "delivery_failed",
      dedupeKey: "deliver:1",
      by: "job",
    });
    if (!missed.ok) throw new Error(missed.code);
    const desk = await loadOperatorDesk(svc());
    expect(desk.silence.some((c) => c.id === silence.rows[0]!.id)).toBe(true);
    expect(silenceLine()).toBe("Покупатель молчит дольше 10 минут");
    expect(desk.walletEmpty.map((w) => w.botId)).toEqual([A]);
    expect(walletLine()).toBe("Кошелёк ИИ пуст");
    expect(desk.channel.some((c) => c.id === channel.value.caseId)).toBe(true);
    expect(channelLine()).toBe("Канал молчит");
    expect(healthLinks(desk.channel.length > 0)).toEqual(["/operator/health", "/operator/crons"]);
    expect(healthLinks(false)).toEqual([]);
    expect(desk.preflight.map((s) => s.botId)).toContain(B);
    expect(desk.preflight.map((s) => s.botId)).not.toContain(A);
    const blocked = desk.preflight.find((s) => s.botId === B);
    expect(preflightLine(blocked?.blockers ?? [])).toContain("Предполёт не пускает");
    expect(preflightLine(blocked?.blockers ?? [])).toContain("нет товаров");
    expect(desk.delivery.some((c) => c.id === missed.value.caseId)).toBe(true);
    expect(deliveryLine(null)).toBe("Выдача не дошла");
  });

  it("книга платформы отдельно от выручки магазина, карточка клиента и лиды не смешиваются", async () => {
    const unpaid = await pg.query<{ id: string }>(
      `insert into v4.invoices (bot_id, period, tariff, tariff_minor, currency, status, confirmed_at, confirmed_by)
       values ($1, '2026-11-01', 'base', 5000, 'KZT', 'confirmed', now(), 'op') returning id`,
      [A],
    );
    const draft = await pg.query<{ id: string }>(
      `insert into v4.invoices (bot_id, period, tariff, tariff_minor, currency)
       values ($1, '2026-12-01', 'base', 9000, 'KZT') returning id`,
      [A],
    );
    const billed = await recordPlatformPayment(svc(), {
      botId: A,
      invoiceId: draft.rows[0]!.id,
      amountMinor: 9000,
      currency: "KZT",
      externalRef: "bill-1",
      by: "operator",
    });
    if (!billed.ok) throw new Error(billed.code);
    const desk = await loadOperatorDesk(svc());
    const book = (b: string, c: string) =>
      desk.books.find((x) => x.book === b && x.currency === c)?.minor ?? 0;
    expect(book("billing", "KZT")).toBe(9000);
    expect(book("sales", "KZT")).not.toBe(book("billing", "KZT"));
    expect(Number(desk.unpaidInvoices)).toBeGreaterThanOrEqual(1);
    const board = moneyBoard({
      books: desk.books,
      confirmedInvoices: Number(desk.confirmedInvoices),
      unpaidInvoices: Number(desk.unpaidInvoices),
    });
    expect(desk.books.find((b) => b.book === "billing" && b.currency === "KZT")?.minor).toBe(9000);
    expect(board.billing).toContain("Книга платформы");
    expect(board.billing).toContain("90.00 KZT");
    expect(board.billing).toContain("Неоплаченный счёт");
    expect(board.sales).toContain("Выручка магазина");
    expect(board.sales).not.toContain("90.00 KZT");
    expect(unpaid.rows[0]!.id).toBeTruthy();
    const card = clientCard({
      botId: A,
      name: "Копилка",
      niche: "школа",
      modules: ["courses"],
      tokenSet: true,
      channels: ["telegram", "instagram"],
      team: ["карим"],
      note: "смотрит чеки сам",
      paused: true,
      servedBy: "v2",
    });
    expect(card).toContain("Ниша школа");
    expect(card).toContain("Модули courses");
    expect(card).toContain("Токен у оператора");
    expect(card).not.toContain("secret-token");
    expect(card).toContain("Каналы telegram, instagram");
    expect(card).toContain("Команда карим");
    expect(card).toContain("Заметка смотрит чеки сам");
    expect(card).toContain("Пауза");
    expect(card).toContain("served_by v2");
    expect(card).toContain(`Журнал /operator/clients/${A}?tab=log`);
    const cases = ["lead", "module_request", "payment_on_closed", "channel_down"].map((kind) => ({
      id: kind,
      botId: A,
      shop: "Магазин",
      kind,
      title: kind,
    }));
    const queue = splitQueueCases(cases);
    expect(queue.leads.map((c) => c.kind)).toEqual(["lead", "module_request"]);
    expect(queue.stuck.map((c) => c.kind)).toEqual(["payment_on_closed", "channel_down"]);
    expect(queue.leads.some((c) => queue.stuck.includes(c))).toBe(false);
  });
});
