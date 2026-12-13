import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openCase } from "./cases/cases";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import { moveLead, pipelineBoard, saveLead, type BoardCard, type Board } from "./pipeline";

/**
 * Воронка сделок (131, этап 9.12), как в v3: заказ стоит по статусу и деньгам;
 * заявку продавец заводит и двигает сам (с условием на версию); передача
 * продавцу — заявка сама, повтор дописывает заметку; заказ покупателя после
 * заявки — заявка с доски уходит; закрытые видны 30 дней; «забыть» удаляет заявки.
 */
const A = "a1a1a1a1-0000-4000-8000-00000000a131";
const B = "b1b1b1b1-0000-4000-8000-00000000b131";
let pg: PGlite;
const db = (bot = A) => pgliteV4(pg, { botId: bot });
let n = 0;

const buyer = (bot = A) =>
  touchBuyer(db(bot), { botId: bot, channel: "telegram", externalId: `p-${++n}`, country: "KZ" });

async function handoff(buyerId: string, summary: string) {
  await openCase(db(), {
    botId: A,
    kind: "handoff",
    dedupeKey: `shop:${buyerId}:${++n}`,
    by: "buyer",
    buyerId,
    detail: { summary },
  });
}

async function order(buyerId: string) {
  const p = await saveProduct(db(), {
    botId: A,
    title: `Т${++n}`,
    kind: "file",
    priceMinor: 300_000,
  });
  if (!p.ok) throw new Error(p.code);
  const o = await placeOrder(db(), {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [p.value],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  return o.value;
}

const cardsOf = (b: Board, stage: string) => b.columns.find((c) => c.stage === stage)!.cards;
const leadBy = (b: Board, pred: (c: BoardCard) => boolean) =>
  b.columns.flatMap((c) => c.cards).find((c) => c.kind === "lead" && pred(c));

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => pg.close());

describe("воронка сделок", () => {
  it("заказ: не оплачен — «Ждём оплату», отменён — «Потеряна»", async () => {
    const b1 = await buyer();
    const o1 = await order(b1);
    const o2 = await order(await buyer());
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 'buyer', closed_at = now() where id = $1",
      [o2.id],
    );
    const board = await pipelineBoard(db(), A);
    expect(
      cardsOf(board, "awaiting_payment").some((c) => c.kind === "order" && c.orderId === o1.id),
    ).toBe(true);
    expect(cardsOf(board, "lost").some((c) => c.kind === "order" && c.orderId === o2.id)).toBe(
      true,
    );
    expect(board.ordersMore).toBe(false);
  });

  it("заявка вручную: без имени и контакта — отказ; правка и этап с условием на версию", async () => {
    expect(await saveLead(db(), { botId: A, by: "seller:o" })).toEqual({
      ok: false,
      code: "lead_empty",
    });
    const made = await saveLead(db(), {
      botId: A,
      name: "Алия",
      contact: "+7 701 123 45 67",
      amountMinor: 1_500_000,
      currency: "kzt",
      by: "seller:o",
    });
    if (!made.ok || made.value === "stale") throw new Error("not saved");
    const { id, rev } = made.value;
    let board = await pipelineBoard(db(), A);
    expect(leadBy(board, (c) => c.kind === "lead" && c.id === id)).toMatchObject({
      stage: "new",
      name: "Алия",
      currency: "KZT",
      amountMinor: 1_500_000,
      source: "manual",
    });
    const moved = await moveLead(db(), { botId: A, id, rev, stage: "in_progress", by: "seller:o" });
    expect(moved).toEqual({ ok: true, value: rev + 1 });
    // Старая версия — stale, ничего не меняется.
    expect(await moveLead(db(), { botId: A, id, rev, stage: "lost", by: "seller:b" })).toEqual({
      ok: true,
      value: "stale",
    });
    expect(await saveLead(db(), { botId: A, id, rev, name: "Другая", by: "seller:b" })).toEqual({
      ok: true,
      value: "stale",
    });
    board = await pipelineBoard(db(), A);
    expect(leadBy(board, (c) => c.kind === "lead" && c.id === id)?.stage).toBe("in_progress");
  });

  it("два продавца двигают одновременно — выигрывает один", async () => {
    const made = await saveLead(db(), { botId: A, name: "Гонка", by: "seller:o" });
    if (!made.ok || made.value === "stale") throw new Error("not saved");
    const { id, rev } = made.value;
    const both = await Promise.all([
      moveLead(db(), { botId: A, id, rev, stage: "won", by: "seller:a" }),
      moveLead(db(), { botId: A, id, rev, stage: "lost", by: "seller:b" }),
    ]);
    expect(both.filter((r) => r.ok && r.value === "stale")).toHaveLength(1);
  });

  it("передача продавцу — заявка; повтор — в ту же заметку; заказ после неё — заявка уходит с доски", async () => {
    const b = await buyer();
    await pg.query("update v4.buyers set name = 'Динара' where id = $1", [b]);
    await handoff(b, "Хочу букет на завтра");
    await handoff(b, "Нужна доставка");
    let board = await pipelineBoard(db(), A);
    const lead = leadBy(board, (c) => c.kind === "lead" && c.buyerId === b);
    expect(lead).toMatchObject({
      stage: "new",
      source: "handoff",
      name: "Динара",
      note: "Хочу букет на завтра\nНужна доставка",
    });
    await order(b);
    board = await pipelineBoard(db(), A);
    expect(leadBy(board, (c) => c.kind === "lead" && c.buyerId === b)).toBeUndefined();
  });

  it("после закрытой заявки передача открывает новую; закрытая старше 30 дней — не на доске", async () => {
    const b = await buyer();
    await handoff(b, "Первый вопрос");
    let board = await pipelineBoard(db(), A);
    const first = leadBy(board, (c) => c.kind === "lead" && c.buyerId === b);
    if (!first || first.kind !== "lead") throw new Error("no lead");
    await moveLead(db(), { botId: A, id: first.id, rev: first.rev, stage: "lost", by: "seller:o" });
    await handoff(b, "Снова пишу");
    board = await pipelineBoard(db(), A);
    const leads = board.columns
      .flatMap((c) => c.cards)
      .filter((c) => c.kind === "lead" && c.buyerId === b);
    expect(leads.map((c) => c.stage).sort()).toEqual(["lost", "new"]);
    // Открыть закрытую, пока есть другая открытая, нельзя.
    const lost = leads.find((c) => c.stage === "lost")! as Extract<BoardCard, { kind: "lead" }>;
    expect(
      await moveLead(db(), {
        botId: A,
        id: lost.id,
        rev: lost.rev + 1,
        stage: "new",
        by: "seller:o",
      }),
    ).toEqual({ ok: false, code: "lead_other_open" });
    const later = await pipelineBoard(db(), A, new Date(Date.now() + 31 * 86_400_000));
    expect(
      later.columns.flatMap((c) => c.cards).some((c) => c.kind === "lead" && c.id === lost.id),
    ).toBe(false);
  });

  it("«забыть покупателя» удаляет его заявки; чужой магазин заявку не видит и не правит", async () => {
    const b = await buyer();
    await handoff(b, "Мой телефон 8 701 000 00 00");
    await pg.query("select v4.forget_buyer($1, $2, 'seller')", [A, b]);
    const left = await pg.query("select count(*)::int n from v4.leads where buyer_id = $1", [b]);
    expect(left.rows[0]).toEqual({ n: 0 });

    const made = await saveLead(db(), { botId: A, name: "Своя", by: "seller:o" });
    if (!made.ok || made.value === "stale") throw new Error("not saved");
    const asB = db(B);
    expect((await pipelineBoard(asB, B)).columns.flatMap((c) => c.cards)).toEqual([]);
    expect(
      await moveLead(asB, {
        botId: B,
        id: made.value.id,
        rev: made.value.rev,
        stage: "won",
        by: "x",
      }),
    ).toEqual({ ok: false, code: "lead_not_found" });
    expect(
      await moveLead(asB, {
        botId: A,
        id: made.value.id,
        rev: made.value.rev,
        stage: "won",
        by: "x",
      }),
    ).toEqual({ ok: false, code: "foreign_bot" });
  });
});
