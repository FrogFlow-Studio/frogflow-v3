import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runV4LostReasons } from "@/app/admin/v4-lost.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { parkedAgentModel, scriptedAgentModel } from "../agent/model";
import { createOrder, recordPayment } from "../core/money/money";
import { pgliteV4, v4Db } from "../test/pg";
import { aiLostReasons, lostReportLast, lostTalks, parseReasons, weekStart } from "./lost-sales";

/**
 * «Почему не купили» (070): в выборку идут разговоры без оплаты, оплативший —
 * нет; имена модели не уходят; разбор недели один (второй клик — готовый отчёт без
 * списания; два клика сразу — одна оплата модели); плохой ответ — без списания и
 * без отчёта; стоянка модели — parked; чужой магазин отчёта не видит.
 */
const A = "a8a8a8a8-0000-4000-8000-000000007001";
const B = "b8b8b8b8-0000-4000-8000-000000007002";
const NOW = new Date("2026-12-10T10:00:00Z");
let pg: PGlite;

async function buyer(bot: string, name: string) {
  return (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', $2) returning id",
      [bot, name],
    )
  ).rows[0]!.id;
}
async function say(
  bot: string,
  b: string,
  author: "buyer" | "bot",
  text: string,
  hoursAgo: number,
) {
  await pg.query(
    `insert into v4.messages (bot_id, buyer_id, channel, direction, author, text, created_at)
     values ($1, $2, 'telegram', $3, $4, $5, $6)`,
    [
      bot,
      b,
      author === "buyer" ? "in" : "out",
      author,
      text,
      new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(),
    ],
  );
}
const balance = async () =>
  Number(
    (
      await pg.query<{ b: string }>(
        "select coalesce((select balance_micro_usd from v4.ai_wallet where bot_id = $1), 0) b",
        [A],
      )
    ).rows[0]!.b,
  );

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const product = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Ваза', 'file', 500000) returning id",
      [A],
    )
  ).rows[0]!.id;
  const lost1 = await buyer(A, "Айгерим Секретова");
  await say(A, lost1, "buyer", "Сколько доставка в Караганду?", 30);
  await say(A, lost1, "bot", "Доставка 3000 ₸, 5 дней.", 30);
  await say(A, lost1, "buyer", "Дорого, подумаю", 29);
  const lost2 = await buyer(A, "Ержан");
  await say(A, lost2, "buyer", "Есть Kaspi рассрочка?", 5);
  const old = await buyer(A, "Старый");
  await say(A, old, "buyer", "Привет", 24 * 9);
  const paid = await buyer(A, "Оплатил");
  await say(A, paid, "buyer", "Беру вазу", 10);
  const db = pgliteV4(pg, { botId: A });
  const o = await createOrder(db, {
    botId: A,
    buyerId: paid,
    country: "KZ",
    productIds: [product],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  const p = await recordPayment(db, {
    botId: A,
    orderId: o.value.id,
    amountMinor: o.value.totalMinor,
    currency: "KZT",
    method: "transfer",
    externalRef: "lost-paid",
    by: "t",
  });
  if (!p.ok) throw new Error(p.code);
  // Часы теста — 10.12: заказ оформлен в окне недели.
  await pg.query("update v4.orders set created_at = $2 where id = $1", [
    o.value.id,
    new Date(NOW.getTime() - 9 * 3_600_000).toISOString(),
  ]);
  const foreign = await buyer(B, "Чужой");
  await say(B, foreign, "buyer", "Чужой вопрос", 3);
}, 60_000);
afterAll(async () => pg?.close());

const run = (model: Parameters<typeof aiLostReasons>[0]["model"], now = NOW) =>
  aiLostReasons({
    db: pgliteV4(pg, { botId: A }),
    walletDb: pgliteV4(pg),
    model,
    markupBp: async () => 2500,
    botId: A,
    lang: "ru",
    by: "seller",
    now,
  });

describe("почему не купили", () => {
  it("неделя — понедельник по Алматы", () => {
    expect(weekStart(new Date("2026-12-10T10:00:00Z"))).toBe("2026-12-07");
    // Воскресенье 21:00 UTC — уже понедельник в Алматы.
    expect(weekStart(new Date("2026-12-13T21:00:00Z"))).toBe("2026-12-14");
  });

  it("в выборке разговоры без оплаты за 7 дней, без имён; свежие первыми", async () => {
    const r = await lostTalks(pgliteV4(pg, { botId: A }), {
      botId: A,
      since: new Date(NOW.getTime() - 7 * 86_400_000),
      until: NOW,
    });
    expect(r.total).toBe(2);
    expect(r.talks[0]!.messages).toEqual([{ from: "buyer", text: "Есть Kaspi рассрочка?" }]);
    expect(r.talks[1]!.messages.map((m) => m.text)).toEqual([
      "Сколько доставка в Караганду?",
      "Доставка 3000 ₸, 5 дней.",
      "Дорого, подумаю",
    ]);
    expect(JSON.stringify(r)).not.toContain("Айгерим");
    expect(JSON.stringify(r)).not.toContain("Беру вазу");
  });

  it("стоянка — parked; пустой кошелёк и плохой ответ — без отчёта и без списания", async () => {
    expect(await run(parkedAgentModel)).toEqual({ ok: false, code: "parked" });
    expect(
      await runV4LostReasons({ tenant: { id: A } } as unknown as TenantContext, {
        lang: "ru",
        by: "s",
      }),
    ).toEqual({ ok: false, code: "parked" });
    expect(await run(scriptedAgentModel([{ text: '{"reasons":[]}' }]))).toEqual({
      ok: false,
      code: "wallet_empty",
    });
    await pg.query("select v4.ai_credit($1, 'topup', 1000000, 'тест', 'operator')", [A]);
    expect(await run(scriptedAgentModel([{ text: "не знаю" }]))).toEqual({
      ok: false,
      code: "bad_answer",
    });
    expect(await balance()).toBe(1_000_000);
    expect(await lostReportLast(pgliteV4(pg, { botId: A }), A)).toBeNull();
  });

  it("разбор недели: два клика сразу — одна оплата; повтор — готовый отчёт без списания", async () => {
    const answer = {
      text: '{"reasons":[{"reason":"Дорогая доставка: «Дорого, подумаю»","fix":"Покажите бесплатную доставку от 20 000 ₸","talks":1},{"reason":"Спрашивают рассрочку","fix":"Добавьте Kaspi Red в анкету","talks":1}]}',
      costMicroUsd: 8000,
    };
    const m1 = scriptedAgentModel([answer]);
    const m2 = scriptedAgentModel([answer]);
    const [x, y] = await Promise.all([run(m1), run(m2)]);
    const results = [x, y];
    const fresh = results.filter((r) => r.ok && r.fresh);
    expect(fresh).toHaveLength(1);
    expect(results.filter((r) => !r.ok).map((r) => (r.ok ? "" : r.code))).toEqual(["busy"]);
    expect(m1.requests.length + m2.requests.length).toBe(1);
    expect(await balance()).toBe(990_000);
    const sent = JSON.parse(String((m1.requests[0] ?? m2.requests[0])!.messages[0]!.content)) as {
      talks_total: number;
    };
    expect(sent.talks_total).toBe(2);

    const again = await run(scriptedAgentModel([answer]));
    expect(again).toMatchObject({ ok: true, fresh: false, costMicroUsd: 0 });
    expect(await balance()).toBe(990_000);
    const last = await lostReportLast(pgliteV4(pg, { botId: A }), A);
    expect(last).toMatchObject({ weekStart: "2026-12-07", talks: 2, lang: "ru" });
    expect(last!.reasons[1]).toEqual({
      reason: "Спрашивают рассрочку",
      fix: "Добавьте Kaspi Red в анкету",
      talks: 1,
    });
    expect(await lostReportLast(pgliteV4(pg, { botId: B }), B)).toBeNull();
  });

  it("разбор ответа: не JSON — null; пустые выкинуты; не больше трёх", () => {
    expect(parseReasons("ok")).toBeNull();
    expect(
      parseReasons(
        '{"reasons":[{"reason":"a","fix":"x"},{"reason":" "},{"reason":"b"},{"reason":"c","talks":-1},{"reason":"d"}]}',
      ),
    ).toEqual([
      { reason: "a", fix: "x", talks: null },
      { reason: "b", fix: "", talks: null },
      { reason: "c", fix: "", talks: null },
    ]);
  });
});
