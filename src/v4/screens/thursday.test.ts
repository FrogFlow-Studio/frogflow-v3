import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parkedAgentModel } from "../agent/model";
import { runOperatorAssistant } from "../assistant/operator";
import { openCase } from "../core/cases/cases";
import { pgliteV4, v4Db } from "../test/pg";
import {
  admitV4Shop,
  burningAnswer,
  claimOperatorDigest,
  consoleRow,
  lookAsSeller,
  MOVE_OFF,
} from "./console";
import { operatorPress } from "./operator-desk";

/**
 * Четверг: пульт. Красная строка называет магазин, оплата не пишется,
 * флаг не меняется, сводка оператору одна и покупателю не уходит.
 */
const A = "a1760000-0000-4000-8000-000000000176";
let pg: PGlite;
const db = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg?.close());

describe("пульт", () => {
  it("ровная строка — всё хорошо, красная называет магазин и оплату не ставит", async () => {
    const calm = consoleRow({
      botId: A,
      name: "Тихий",
      botOk: true,
      errors24h: 0,
      aiMicroUsd: 0,
      subscriptionOk: true,
      orders: 0,
    });
    expect(calm.text).toBe("Тихий: всё хорошо");
    expect(burningAnswer([calm])).toEqual({
      text: "Всё хорошо. Оплату не ставил.",
      wrotePaid: false,
    });
    const opened = await openCase(db(), {
      botId: A,
      kind: "channel_down",
      dedupeKey: "down",
      by: "test",
    });
    if (!opened.ok) throw new Error(opened.code);
    const before = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.order_events where kind = 'paid'",
    );
    const answer = await runOperatorAssistant({
      db: db(),
      model: parkedAgentModel,
      actor: "operator",
      text: "что горит?",
      lang: "ru",
      services: { names: async () => [{ id: A, name: "Лавка" }] },
    });
    expect(answer.kind).toBe("reply");
    if (answer.kind === "reply") {
      expect(answer.text).toContain("Лавка");
      expect(answer.text).toContain("Оплату не ставил");
      expect(answer.actions).toEqual([]);
    }
    const after = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.order_events where kind = 'paid'",
    );
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
    const first = await operatorPress(db(), {
      action: "close",
      botId: A,
      caseId: opened.value.caseId,
      by: "operator",
    });
    const second = await operatorPress(db(), {
      action: "close",
      botId: A,
      caseId: opened.value.caseId,
      by: "operator",
    });
    expect(first.wrotePaid).toBe(false);
    expect(second.wrotePaid).toBe(false);
    const closed = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.case_events where case_id = $1 and kind = 'closed'",
      [opened.value.caseId],
    );
    expect(closed.rows[0]!.n).toBe(1);
    const shops = (await pg.query("select count(*)::int n from v4.shops")).rows[0] as { n: number };
    expect(admitV4Shop("v2")).toBe(false);
    expect((await pg.query("select count(*)::int n from v4.shops")).rows[0]).toEqual(shops);
  });

  it("сводка оператору одна, покупателю не адресована, пустым никому не пишет", async () => {
    const quiet = await claimOperatorDigest(db(), {
      day: "2026-12-10",
      rows: [
        consoleRow({
          botId: A,
          name: "Тихий",
          botOk: true,
          errors24h: 0,
          aiMicroUsd: 0,
          subscriptionOk: true,
          orders: 0,
        }),
      ],
    });
    expect(quiet).toEqual({ audience: "operator", text: null });
    const hot = consoleRow({
      botId: A,
      name: "Лавка",
      botOk: false,
      errors24h: 2,
      aiMicroUsd: 0,
      subscriptionOk: true,
      orders: 1,
    });
    const once = await claimOperatorDigest(db(), { day: "2026-12-11", rows: [hot] });
    expect(once.audience).toBe("operator");
    expect(once.text).toContain("Лавка");
    const again = await claimOperatorDigest(db(), { day: "2026-12-11", rows: [hot] });
    expect(again.text).toBeNull();
  });

  it("глазами продавца пишет журнал и не трогает флаг", async () => {
    const seen = await lookAsSeller(db(), { botId: A, by: "operator", servedBy: "v2" });
    expect(seen.servedBy).toBe("v2");
    expect(seen.wroteOrder).toBe(false);
    expect(seen.href).toBe(`/operator/clients/${A}`);
    const log = await pg.query(
      "select action from v4.assistant_log where bot_id = $1 and action = 'look_as_seller'",
      [A],
    );
    expect(log.rows).toHaveLength(1);
    const move = readFileSync("src/routes/operator._authed.v4-move.tsx", "utf8");
    expect(readFileSync("src/v4/screens/console.ts", "utf8")).toContain(MOVE_OFF);
    expect(move).not.toContain("setServedBy");
    const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      crons?: { path: string }[];
      git?: { deploymentEnabled?: Record<string, boolean> };
    };
    expect((vercel.crons ?? []).some((c) => c.path.includes("/api/v4/cron"))).toBe(false);
    expect(vercel.git?.deploymentEnabled?.v4).toBe(false);
  });
});
