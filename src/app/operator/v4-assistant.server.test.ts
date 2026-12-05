import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scriptedAgentModel } from "@/v4/agent/model";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { askV4OperatorAssistant } from "./v4-assistant.server";

/** Помощник оператора в пульте: модель на стоянке — «выключен»; ответ — с его действиями. */
const A = "aaaaaaaa-0000-4000-8000-00000000a055";
let pg: PGlite;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("помощник оператора в пульте", () => {
  it("модель на стоянке молчит, «что горит» читает строки и оплату не ставит", async () => {
    expect(
      await askV4OperatorAssistant(
        { text: "привет", actor: "operator:yakov" },
        { db: pgliteV4(pg), services: {} },
      ),
    ).toEqual({ state: "off" });
    const burning = await askV4OperatorAssistant(
      { text: "Что горит?", actor: "operator:yakov" },
      { db: pgliteV4(pg), services: { names: async () => [{ id: A, name: "Лавка" }] } },
    );
    expect(burning.state).toBe("reply");
    if (burning.state === "reply") expect(burning.text).toContain("Оплату не ставил");
  });

  it("ответ с действиями; карточка клиента — через тот же текст, что на странице клиента", async () => {
    const model = scriptedAgentModel([
      { toolCalls: [{ id: "c", name: "client_card", input: { bot_id: A } }] },
      { text: "Копилка на v2." },
    ]);
    const r = await askV4OperatorAssistant(
      { text: "Кто обслуживает Копилку?", actor: "operator:yakov" },
      { db: pgliteV4(pg), model, services: { clientCard: async () => "Копилка · v2" } },
    );
    expect(r).toEqual({
      state: "reply",
      text: "Копилка на v2.",
      actions: [{ name: "client_card", ok: true }],
    });
    expect(JSON.stringify(model.requests[1]!.messages.at(-1))).toContain("Копилка · v2");
  });
});
