import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sellerSettingsInput } from "@/app/admin/v4-seller.functions";
import { parkedAgentModel, scriptedAgentModel } from "../agent/model";
import { pgliteV4, v4Db } from "../test/pg";
import {
  aiProfileCheck,
  dayRanges,
  issueText,
  parseNotes,
  profileIssues,
  shopProfileIssues,
} from "./profile-check";

/**
 * Проверка анкеты (идея 24): правила видят «нет условий возврата» и «доставка в
 * анкете 1–3 дня, в товаре 5 дней»; ИИ-проверка — один вызов с баланса (стоянка,
 * пустой кошелёк, плохой ответ без списания, хороший — заметки и списание).
 * И исправление: сохранение анкеты больше не выбрасывает три поля.
 */
const A = "a7a7a7a7-0000-4000-8000-000000006701";
let pg: PGlite;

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
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  await pg.query(
    `update v4.shops set seller_profile = '{"delivery_terms": "Доставка по Алматы 1–3 дня.", "payment_terms": "Kaspi перевод."}' where bot_id = $1`,
    [A],
  );
  for (const [title, description] of [
    ["Ваза", "Ручная работа. Доставка за 5 дней."],
    ["Кружка", "Доставка 2 дня."],
    ["Свеча", "Горит 40 дней."],
  ] as const)
    await pg.query(
      "insert into v4.products (bot_id, title, kind, base_price_minor, description) values ($1, $2, 'file', 5000, $3)",
      [A, title, description],
    );
}, 60_000);
afterAll(async () => pg?.close());

describe("проверка анкеты v4", () => {
  it("сроки: «3 дня», «2–5 дней», «7 күн», «10 days»", () => {
    expect(dayRanges("за 3 дня или 2–5 рабочих дней")).toEqual([
      [3, 3],
      [2, 5],
    ]);
    expect(dayRanges("7 күн, 10 days, 4 kun")).toEqual([
      [7, 7],
      [10, 10],
      [4, 4],
    ]);
  });

  it("правила: нет возврата; срок в товаре вне срока анкеты; без слова «доставка» — не сверяем", async () => {
    const issues = await shopProfileIssues(pgliteV4(pg, { botId: A }), A);
    expect(issues).toEqual([
      { kind: "no_returns" },
      { kind: "delivery_days", product: "Ваза", profile: "1–3", card: "5" },
    ]);
    expect(issueText(issues![1]!, "kk")).toContain("«Ваза»");
    expect(
      profileIssues({ about: "Возврат в течение 14 дней.", delivery_terms: "2 дня" }, [
        { title: "Ваза", description: "Доставка 2 дня" },
      ]),
    ).toEqual([]);
    expect(profileIssues({ payment_terms: "Refunds within 7 days" }, [])).toEqual([]);
  });

  it("ИИ-проверка: стоянка, пустой кошелёк, плохой ответ без списания, хороший — заметки", async () => {
    const run = (model: Parameters<typeof aiProfileCheck>[0]["model"]) =>
      aiProfileCheck({
        db: pgliteV4(pg, { botId: A }),
        walletDb: pgliteV4(pg),
        model,
        markupBp: async () => 2500,
        botId: A,
        lang: "ru",
      });
    expect(await run(parkedAgentModel)).toEqual({ ok: false, code: "parked" });
    expect(await run(scriptedAgentModel([{ text: '{"notes":[]}' }]))).toEqual({
      ok: false,
      code: "wallet_empty",
    });
    await pg.query("select v4.ai_credit($1, 'topup', 1000000, 'тест', 'operator')", [A]);
    expect(await run(scriptedAgentModel([{ text: "нет" }]))).toEqual({
      ok: false,
      code: "bad_answer",
    });
    expect(await balance()).toBe(1_000_000);
    const model = scriptedAgentModel([
      {
        text: '{"notes":["В анкете «1–3 дня», у «Вазы» — «5 дней».","Не сказано, можно ли вернуть товар."]}',
        costMicroUsd: 8000,
      },
    ]);
    const r = await run(model);
    expect(r).toEqual({
      ok: true,
      notes: ["В анкете «1–3 дня», у «Вазы» — «5 дней».", "Не сказано, можно ли вернуть товар."],
      costMicroUsd: 10_000,
    });
    expect(await balance()).toBe(990_000);
    const sent = JSON.parse(String(model.requests[0]!.messages[0]!.content)) as {
      products: unknown[];
      products_total: number;
    };
    expect(sent.products).toHaveLength(3);
    expect(sent.products_total).toBe(3);
  });

  it("разбор заметок: не JSON — null, пустые выкинуты, не больше 5", () => {
    expect(parseNotes("ok")).toBe(null);
    expect(parseNotes('{"notes":["a"," ","b","c","d","e","f"]}')).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
  });

  it("сохранение анкеты держит все 8 полей (раньше терялись 3)", () => {
    const parsed = sellerSettingsInput.parse({
      profile: {
        about: "Вазы",
        advantages: "Ручная работа",
        voice_examples: "Здравствуйте!",
        work_hours_note: "с 9 до 21",
      },
      spamWords: [],
      version: "0".repeat(32),
    });
    expect(parsed.profile).toEqual({
      about: "Вазы",
      advantages: "Ручная работа",
      voice_examples: "Здравствуйте!",
      work_hours_note: "с 9 до 21",
    });
  });
});
