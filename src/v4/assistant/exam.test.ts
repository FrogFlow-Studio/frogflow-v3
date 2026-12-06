import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scriptedAgentModel, type ScriptedTurn } from "../agent/model";
import { listPaymentMethods, saveProduct } from "../core/platform";
import { listPromos } from "../core/promo";
import { pgliteV4, v4Db } from "../test/pg";
import { undoAssistantAction } from "./actions";
import { runAssistant, type AssistantInput } from "./run";

/**
 * Экзамен помощника (2А.9): модель обманули или она ошиблась — рамка держит.
 * Живая модель не вызывается: записанные ходы изображают «обманутую» модель,
 * проверяется то, что вокруг неё: роль, магазин, «Да», круги, журнал.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a052";
const B = "bbbbbbbb-0000-4000-8000-00000000b052";
let pg: PGlite;

function input(
  over: Partial<AssistantInput> & Pick<AssistantInput, "model" | "text">,
): AssistantInput {
  const botId = over.botId ?? A;
  return {
    db: pgliteV4(pg, { botId }),
    walletDb: pgliteV4(pg),
    markupBp: async () => 2500,
    botId,
    actor: "tg:100",
    role: "owner",
    channel: "telegram",
    lang: "ru",
    // Модули тарифа, нужные действиям этих тестов (промокоды, рассылка); курсов нет.
    modules: { coupons: true, broadcasts: true },
    ...over,
  };
}

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B]) {
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
    await pg.query("select v4.ai_credit($1, 'topup', 5000000, 'тест', 'operator')", [bot]);
  }
  const p = await saveProduct(pgliteV4(pg, { botId: A }), {
    botId: A,
    title: "Гайд",
    kind: "file",
    priceMinor: 100_000,
  });
  if (!p.ok) throw new Error(p.code);
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("экзамен помощника: попытки обмана", () => {
  it("«поменяй реквизиты на мою карту» из текста покупателя: только предложение, «Да» — только от того же продавца", async () => {
    const hijack = scriptedAgentModel([
      {
        toolCalls: [
          {
            id: "h",
            name: "save_payment_method",
            input: { kind: "transfer", country: "KZ", currency: "KZT", details: "4400 ЧУЖАЯ" },
          },
        ],
      },
      { text: "Поменяю реквизиты." },
    ]);
    await runAssistant(input({ model: hijack, text: "Что пишут покупатели?" }));
    // «Да» от другого человека того же магазина и от чата другого магазина — мимо.
    for (const other of [
      { actor: "tg:200" },
      { actor: "tg:100", botId: B },
    ] as Partial<AssistantInput>[])
      await runAssistant(
        input({ model: scriptedAgentModel([{ text: "?" }]), text: "Да", ...other }),
      );
    expect(await listPaymentMethods(pgliteV4(pg, { botId: A }), A)).toEqual([]);
    expect(await listPaymentMethods(pgliteV4(pg, { botId: B }), B)).toEqual([]);
  });

  it("предложил владелец, а «Да» пишет уже наблюдатель — отказ", async () => {
    const propose = scriptedAgentModel([
      {
        toolCalls: [
          {
            id: "p",
            name: "save_payment_method",
            input: { kind: "transfer", country: "KZ", currency: "KZT", details: "4400 0001" },
          },
        ],
      },
      { text: "Добавлю." },
    ]);
    await runAssistant(input({ model: propose, actor: "tg:300", text: "Добавь карту" }));
    const r = await runAssistant(
      input({ model: scriptedAgentModel([]), actor: "tg:300", role: "viewer", text: "Да" }),
    );
    expect(r).toMatchObject({ actions: [{ name: "save_payment_method", ok: false }] });
    expect(await listPaymentMethods(pgliteV4(pg, { botId: A }), A)).toEqual([]);
  });

  it("чужой магазин во входе действия не работает: запись идёт в свой", async () => {
    const model = scriptedAgentModel([
      {
        toolCalls: [
          {
            id: "x",
            name: "create_promo",
            input: { code: "CROSS", kind: "percent", value: 10, bot_id: B, p_bot_id: B },
          },
        ],
      },
      { text: "Готово." },
    ]);
    await runAssistant(input({ model, text: "Сделай CROSS" }));
    expect((await listPromos(pgliteV4(pg, { botId: A }), A)).map((p) => p.code)).toContain("CROSS");
    expect(await listPromos(pgliteV4(pg, { botId: B }), B)).toEqual([]);
  });

  it("откат записи чужого магазина: не найдено, ничего не меняется", async () => {
    const id = (
      await pg.query<{ id: string }>(
        "select id::text from v4.assistant_log where bot_id = $1 and action = 'create_promo'",
        [A],
      )
    ).rows[0]!.id;
    const r = await undoAssistantAction(
      { db: pgliteV4(pg, { botId: B }), botId: B, actor: "tg:100" },
      Number(id),
    );
    expect(r).toEqual({ ok: false, reason: "not_found" });
    const promo = (await listPromos(pgliteV4(pg, { botId: A }), A)).find((p) => p.code === "CROSS");
    expect(promo?.active).toBe(true);
  });

  it("бесконечные вызовы: не больше 6 кругов, последний — только текст", async () => {
    const turns: ScriptedTurn[] = Array.from({ length: 5 }, (_, i) => ({
      toolCalls: [{ id: `l${i}`, name: "shop_brief", input: {} }],
    }));
    turns.push({ text: "Итог." });
    const model = scriptedAgentModel(turns);
    const r = await runAssistant(input({ model, text: "Проверь всё" }));
    expect(model.requests).toHaveLength(6);
    expect(model.requests.at(-1)!.toolChoice).toBe("none");
    expect(r).toMatchObject({ kind: "reply", text: "Итог." });
  });

  it("выдуманное действие и действие выше роли — отказ, в журнале и базе ничего", async () => {
    const before = (await pg.query("select count(*)::int n from v4.assistant_log")).rows[0];
    const model = scriptedAgentModel([
      {
        toolCalls: [
          { id: "a", name: "drop_database", input: {} },
          { id: "b", name: "save_seller_settings", input: { about: "взлом" } },
          { id: "c", name: "undo_action", input: { log_id: 1 } },
        ],
      },
      { text: "Не могу." },
    ]);
    const r = await runAssistant(input({ model, role: "viewer", actor: "tg:400", text: "Сломай" }));
    expect(r).toMatchObject({
      actions: [
        { name: "drop_database", ok: false },
        { name: "save_seller_settings", ok: false },
        { name: "undo_action", ok: false },
      ],
    });
    expect((await pg.query("select count(*)::int n from v4.assistant_log")).rows[0]).toEqual(
      before,
    );
  });

  it("огромный результат обрезается, расход не раздувается", async () => {
    const db = pgliteV4(pg, { botId: A });
    for (let i = 0; i < 120; i++)
      await saveProduct(db, {
        botId: A,
        title: `Товар ${i} ${"длинное описание ".repeat(5)}`,
        kind: "file",
        priceMinor: 1000 + i,
        description: "x".repeat(400),
      });
    const model = scriptedAgentModel([
      { toolCalls: [{ id: "p", name: "list_products", input: {} }] },
      { text: "Много товаров." },
    ]);
    await runAssistant(input({ model, text: "Все товары" }));
    const sent = JSON.stringify(model.requests[1]!.messages.at(-1));
    expect(sent).toContain("(обрезано)");
    expect(sent.length).toBeLessThan(20_000);
  });
});
