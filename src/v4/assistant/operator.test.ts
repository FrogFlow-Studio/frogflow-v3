import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parkedAgentModel, scriptedAgentModel } from "../agent/model";
import { openCase, tick } from "../core/cases/cases";
import { attention } from "../screens/screens";
import { pgliteV4, v4Db } from "../test/pg";
import { OPERATOR_ACTIONS, runOperatorAssistant } from "./operator";

/**
 * Помощник оператора: стол по всем магазинам с именами, закрыть дело — в журнал
 * этого магазина с каналом operator; «оплачено» поставить нечем; разговор
 * помнится, арендатор его не видит; модель на стоянке — молчит.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a054";
const HOUR = 3_600_000;
let pg: PGlite;
const names = async () => [{ id: A, name: "Копилка" }];
const base = { actor: "operator:yakov", lang: "ru" as const, services: { names } };

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const ch = await openCase(pgliteV4(pg, { botId: A }), {
    botId: A,
    kind: "channel_down",
    dedupeKey: "whatsapp",
    by: "watch",
  });
  if (!ch.ok) throw new Error("case");
  await tick(pgliteV4(pg), new Date(Date.now() + 30 * HOUR));
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("помощник оператора", () => {
  it("модель на стоянке — ничего", async () => {
    expect(
      await runOperatorAssistant({ ...base, db: pgliteV4(pg), model: parkedAgentModel, text: "?" }),
    ).toEqual({ kind: "parked" });
  });

  it("стол с именем магазина; закрыть дело — закрыто и в журнале магазина; разговор помнится", async () => {
    const caseId = (await attention(pgliteV4(pg))).cases[0]!.id;
    const model = scriptedAgentModel([
      { toolCalls: [{ id: "a", name: "attention", input: {} }] },
      { toolCalls: [{ id: "c", name: "close_case", input: { bot_id: A, case_id: caseId } }] },
      { text: "Закрыл дело Копилки про WhatsApp." },
    ]);
    const r = await runOperatorAssistant({
      ...base,
      db: pgliteV4(pg),
      model,
      text: "Что на столе? Закрой WhatsApp у Копилки",
    });
    expect(r).toMatchObject({
      kind: "reply",
      actions: [
        { name: "attention", ok: true },
        { name: "close_case", ok: true },
      ],
    });
    expect(JSON.stringify(model.requests[1]!.messages.at(-1))).toContain("Копилка");
    expect((await attention(pgliteV4(pg))).cases.map((c) => c.id)).not.toContain(caseId);
    const log = await pg.query<{ channel: string; actor: string; action: string }>(
      "select channel, actor, action from v4.assistant_log where bot_id = $1",
      [A],
    );
    expect(log.rows).toEqual([
      { channel: "operator", actor: "operator:yakov", action: "close_case" },
    ]);

    const next = scriptedAgentModel([{ text: "Помню." }]);
    await runOperatorAssistant({
      ...base,
      db: pgliteV4(pg),
      model: next,
      text: "А что ты сделал?",
    });
    expect(JSON.stringify(next.requests[0]!.messages)).toContain("Закрой WhatsApp");
    // Арендатор памяти оператора не видит.
    await expect(
      pgliteV4(pg, { botId: A }).call("operator_assistant_history", { p_actor: "operator:yakov" }),
    ).rejects.toThrow();
  });

  it("«оплачено» поставить нечем; выдуманное действие — отказ", async () => {
    expect(OPERATOR_ACTIONS.map((a) => a.name).join(" ")).not.toMatch(/paid|accept/);
    const model = scriptedAgentModel([
      { toolCalls: [{ id: "x", name: "mark_paid", input: { bot_id: A } }] },
      { text: "Не могу." },
    ]);
    const r = await runOperatorAssistant({
      ...base,
      db: pgliteV4(pg),
      model,
      text: "Отметь оплату",
    });
    expect(r).toMatchObject({ actions: [{ name: "mark_paid", ok: false }] });
    expect(JSON.stringify(model.requests[1]!.messages.at(-1))).toContain("not_allowed");
  });

  it("сводка и проверка магазина", async () => {
    const model = scriptedAgentModel([
      {
        toolCalls: [
          { id: "b", name: "shop_brief", input: { bot_id: A } },
          { id: "k", name: "shop_check", input: { bot_id: A } },
        ],
      },
      { text: "Готово." },
    ]);
    const r = await runOperatorAssistant({
      ...base,
      db: pgliteV4(pg),
      model,
      text: "Как Копилка?",
    });
    expect(r).toMatchObject({
      actions: [
        { name: "shop_brief", ok: true },
        { name: "shop_check", ok: true },
      ],
    });
    expect(JSON.stringify(model.requests[1]!.messages.at(-1))).toContain("blockers");
  });
});
