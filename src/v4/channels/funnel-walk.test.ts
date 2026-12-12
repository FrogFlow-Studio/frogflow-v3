import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { saveFunnel, stepAction, walkFunnel, type FunnelStep } from "./funnel";
import { startFunnel } from "./funnel-start";
import { runDueWaits, type WaitPost } from "./funnel-wait";

/**
 * Воронка идёт по всем шагам (разбор 15.1, 15.2): дело продавцу по пути,
 * пауза до первой карточки, несколько карточек подряд и после паузы. Ветка,
 * чей шаг не найден, не обрывает воронку молча.
 */

const A = "dddddddd-0000-4000-8000-000000000151";
let pg: PGlite;
const ids: Record<string, string> = {};
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  for (const t of ["Первая", "Вторая", "Третья", "После паузы"]) {
    ids[t] = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, $2, 'file', 5000) returning id",
        [A, t],
      )
    ).rows[0]!.id;
  }
}, 60_000);
afterAll(async () => pg.close());

const card = (t: string) => ({ kind: "card" as const, payload: { productId: ids[t] } });

describe("проход воронки по шагам", () => {
  it("чистая функция: дело, карточка, следующая без паузы, пауза, конец", () => {
    const steps: FunnelStep[] = [
      { position: 1, kind: "case", payload: {} },
      { position: 2, kind: "card", payload: { productId: "a" } },
      { position: 3, kind: "card", payload: { productId: "b" } },
      { position: 4, kind: "wait", payload: { hours: 2 } },
      { position: 5, kind: "card", payload: { productId: "c" } },
    ];
    expect(walkFunnel(steps, 0)).toEqual({
      broken: 0,
      cases: 1,
      productId: "a",
      cardIndex: 1,
      next: { hours: 0, index: 2 },
    });
    expect(walkFunnel(steps, 2)).toEqual({
      broken: 0,
      cases: 0,
      productId: "b",
      cardIndex: 2,
      next: { hours: 2, index: 4 },
    });
    expect(walkFunnel(steps, 4).next).toBeNull();
    // Пауза первой — карточки сейчас нет, следующий шаг заданием.
    expect(walkFunnel([steps[3]!, steps[4]!], 0)).toEqual({
      broken: 0,
      cases: 0,
      productId: null,
      cardIndex: null,
      next: { hours: 2, index: 1 },
    });
  });

  it("карточка без товара — шаг сломан и считается, а не пропускается молча (15.7)", () => {
    const steps: FunnelStep[] = [
      { position: 1, kind: "card", payload: {} },
      { position: 2, kind: "card", payload: { productId: "b" } },
    ];
    expect(walkFunnel(steps, 0)).toMatchObject({ broken: 1, productId: "b", cardIndex: 1 });
  });

  it("товар шага снят с продажи: каталог вместо него не уходит, продавцу дело (15.7)", async () => {
    const gone = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Снят', 'file', 5000) returning id",
        [A],
      )
    ).rows[0]!.id;
    await saveFunnel(db(), {
      botId: A,
      name: "Сломанная",
      triggerKind: "keyword",
      triggerValue: "сломано",
      steps: [{ kind: "card", payload: { productId: gone } }],
    });
    await pg.query(
      "update v4.products set status = 'archived', archived_at = now() where id = $1",
      [gone],
    );
    const r = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "broken-1",
      triggerKind: "keyword",
      triggerValue: "сломано",
      windowOpen: true,
      eventId: "e-broken-1",
    });
    // Воронка ход не забирает: дальше обычный ход магазина, а не каталог от воронки.
    expect(r).toEqual({ taken: false, repeat: false, delivery: null, offerId: null });
    const cases = await pg.query<{ reason: string; line: string }>(
      `select detail->>'reason' reason, detail->>'line' line from v4.cases
        where bot_id = $1 and dedupe_key like 'fb:%'`,
      [A],
    );
    expect(cases.rows).toEqual([{ reason: "funnel_broken", line: "Сломанная" }]);
    const sent = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.funnel_sends where bot_id = $1 and external_ref like '%e-broken-1%'",
      [A],
    );
    expect(sent.rows[0]!.n).toBe(0);
  });

  it("ветка с несуществующим шагом идёт дальше, а не в конец (15.2)", () => {
    const steps: FunnelStep[] = [
      { position: 1, kind: "branch", payload: { button: "more", goto: 9 } },
      { position: 2, kind: "card", payload: { productId: "a" } },
    ];
    expect(
      stepAction({
        steps,
        index: 0,
        button: "more",
        startedAt: new Date(),
        now: new Date(),
        channel: "telegram",
        windowOpen: true,
      }),
    ).toMatchObject({ type: "card" });
  });

  it("дело продавцу, три карточки и пауза доходят до покупателя по одной", async () => {
    await saveFunnel(db(), {
      botId: A,
      name: "Длинная",
      triggerKind: "keyword",
      triggerValue: "палитра",
      steps: [
        { kind: "case", payload: {} },
        card("Первая"),
        card("Вторая"),
        { kind: "wait", payload: { hours: 2 } },
        card("Третья"),
      ],
    });
    const run = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "501",
      triggerKind: "keyword",
      triggerValue: "палитра",
      windowOpen: true,
      eventId: "e1",
    });
    expect(run.delivery?.card.text).toContain("Первая");
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and dedupe_key like 'fc:%'",
      [A],
    );
    expect(cases.rows[0]!.n).toBe(1);
    const got: string[] = [];
    const post: WaitPost = async ({ card: c }) => {
      got.push(c.text);
      return "sent";
    };
    const now = Date.now();
    await runDueWaits(svc(), [A], new Date(now + 60_000), post);
    expect(got).toHaveLength(1);
    expect(got[0]).toContain("Вторая");
    // Пауза 2 часа: раньше ничего.
    await runDueWaits(svc(), [A], new Date(now + 3_600_000), post);
    expect(got).toHaveLength(1);
    await runDueWaits(svc(), [A], new Date(now + 3 * 3_600_000), post);
    expect(got).toHaveLength(2);
    expect(got[1]).toContain("Третья");
    // Конец воронки — дальше ничего, повтор прохода не шлёт.
    await runDueWaits(svc(), [A], new Date(now + 9 * 3_600_000), post);
    expect(got).toHaveLength(2);
    // Тот же пуск ещё раз — повтор, вторых карточек нет.
    const again = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "501",
      triggerKind: "keyword",
      triggerValue: "палитра",
      windowOpen: true,
      eventId: "e1",
    });
    expect(again.repeat).toBe(true);
  });

  it("пауза первой: сейчас обычный ответ магазина, карточка — после паузы", async () => {
    await saveFunnel(db(), {
      botId: A,
      name: "Потом",
      triggerKind: "keyword",
      triggerValue: "позже",
      steps: [{ kind: "wait", payload: { hours: 1 } }, card("После паузы")],
    });
    const run = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "502",
      triggerKind: "keyword",
      triggerValue: "позже",
      windowOpen: true,
      eventId: "e2",
    });
    expect(run).toMatchObject({ taken: true, repeat: false, delivery: null });
    const got: string[] = [];
    await runDueWaits(svc(), [A], new Date(Date.now() + 2 * 3_600_000), async ({ card: c }) => {
      got.push(c.text);
      return "sent";
    });
    expect(got.some((t) => t.includes("После паузы"))).toBe(true);
  });
});
