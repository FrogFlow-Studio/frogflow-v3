import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scriptedAgentModel } from "../agent/model";
import { listPaymentMethods, saveProduct } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { actionsFor, ASSISTANT_ACTIONS } from "./actions";
import { isYes, runAssistant, type AssistantInput } from "./run";

/**
 * «Да» в 4 случаях (2А.8, 050): реквизиты и рассылка модель только предлагает;
 * выполняет следующий ответ «Да» того же человека, один раз, без модели; другой
 * ответ предложение снимает; чужой человек чужое предложение не подтвердит.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a050";
let pg: PGlite;

function input(
  over: Partial<AssistantInput> & Pick<AssistantInput, "model" | "text">,
): AssistantInput {
  return {
    db: pgliteV4(pg, { botId: A }),
    walletDb: pgliteV4(pg),
    markupBp: async () => 2500,
    botId: A,
    actor: "admin:owner",
    role: "owner",
    channel: "telegram",
    lang: "ru",
    // Модули тарифа, нужные действиям этих тестов (промокоды, рассылка); курсов нет.
    modules: { coupons: true, broadcasts: true },
    ...over,
  };
}

const proposeCard = () =>
  scriptedAgentModel([
    {
      toolCalls: [
        {
          id: "m1",
          name: "save_payment_method",
          input: {
            kind: "transfer",
            country: "KZ",
            currency: "KZT",
            details: "Kaspi Gold 4400 0000 0000 0001",
          },
        },
      ],
    },
    { text: "Добавлю перевод на карту Kaspi Gold 4400…0001." },
  ]);

const methods = async () => listPaymentMethods(pgliteV4(pg, { botId: A }), A);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  await pg.query("select v4.ai_credit($1, 'topup', 5000000, 'тест', 'operator')", [A]);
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

describe("подтверждение «Да»", () => {
  it("«Да» — только само слово на 4 языках", () => {
    for (const t of ["да", "Да!", "ДА.", "иә", "Ha", "yes", " «Да» "]) expect(isYes(t)).toBe(true);
    for (const t of ["да, но позже", "давай", "нет", "ok", ""]) expect(isYes(t)).toBe(false);
  });

  it("9 случаев помечены; читать реквизиты может наблюдатель, менять — нет", () => {
    const confirm = ASSISTANT_ACTIONS.filter((a) => a.confirm).map((a) => a.name);
    // Рассылка многим: broadcast, announce_limited_offer («Позвать покупателей», 144) и
    // remind_unpaid (напоминание об оплате всем неоплаченным).
    // Удаление: forget_buyer (обезличить покупателя, не откатывается). Реквизиты: save_payment_method.
    // Деньги заказа: redeem_gift (сумма заказа уменьшается, не откатывается; 21.1),
    // cancel_order, record_payment и refund_order (отмена, ручная оплата, возврат; 162).
    expect(confirm.sort()).toEqual([
      "announce_limited_offer",
      "broadcast",
      "cancel_order",
      "forget_buyer",
      "record_payment",
      "redeem_gift",
      "refund_order",
      "remind_unpaid",
      "save_payment_method",
    ]);
    const viewer = actionsFor("viewer").map((a) => a.name);
    expect(viewer).toContain("list_payment_methods");
    expect(viewer).not.toContain("save_payment_method");
    // Куда идут деньги покупателей, решает владелец (как в v3): менеджер и админ не меняют.
    expect(actionsFor("manager").map((a) => a.name)).not.toContain("save_payment_method");
    expect(actionsFor("admin").map((a) => a.name)).not.toContain("save_payment_method");
    expect(actionsFor("owner").map((a) => a.name)).toContain("save_payment_method");
  });

  it("менеджер не может даже предложить смену реквизитов", async () => {
    const r = await runAssistant(
      input({ model: proposeCard(), role: "manager", actor: "admin:mgr2", text: "Смени карту" }),
    );
    expect(r).toMatchObject({ actions: [{ name: "save_payment_method", ok: false }] });
    expect(r.kind === "reply" && r.confirm).toBeFalsy();
    const open = await pg.query("select 1 from v4.assistant_pending where actor = 'admin:mgr2'");
    expect(open.rows).toEqual([]);
  });

  it("реквизиты: предложено — не сделано; «Да» — сделано без модели и в журнале; второе «Да» — ничего", async () => {
    const r1 = await runAssistant(input({ model: proposeCard(), text: "Добавь мою карту Kaspi" }));
    expect(r1).toMatchObject({
      kind: "reply",
      confirm: { action: "save_payment_method" },
      actions: [{ name: "save_payment_method", ok: false }],
    });
    if (r1.kind !== "reply") throw new Error(r1.kind);
    expect(r1.text).toContain("ответьте «Да»");
    expect(await methods()).toEqual([]);

    const silent = scriptedAgentModel([]);
    const r2 = await runAssistant(input({ model: silent, text: "Да" }));
    expect(r2).toMatchObject({
      kind: "reply",
      costMicroUsd: 0,
      actions: [{ name: "save_payment_method", ok: true }],
    });
    expect(silent.requests).toHaveLength(0);
    expect((await methods()).map((m) => m.details)).toEqual(["Kaspi Gold 4400 0000 0000 0001"]);
    const log = await pg.query<{ request: string; result: string }>(
      "select request, result from v4.assistant_log where bot_id = $1 and action = 'save_payment_method'",
      [A],
    );
    expect(log.rows).toEqual([
      { request: "Добавь мою карту Kaspi\n[подтверждено: Да]", result: "ok" },
    ]);

    const again = scriptedAgentModel([{ text: "Подтверждать нечего." }]);
    const r3 = await runAssistant(input({ model: again, text: "да" }));
    expect(r3).toMatchObject({ kind: "reply", actions: [] });
    expect(again.requests).toHaveLength(1);
    expect(await methods()).toHaveLength(1);
  });

  it("другой ответ снимает предложение; «Да» после него ничего не делает", async () => {
    const before = (await methods()).length;
    await runAssistant(input({ model: proposeCard(), text: "Добавь карту" }));
    await runAssistant(input({ model: scriptedAgentModel([{ text: "Понял." }]), text: "нет" }));
    const after = scriptedAgentModel([{ text: "Подтверждать нечего." }]);
    await runAssistant(input({ model: after, text: "Да" }));
    expect(after.requests).toHaveLength(1);
    expect(await methods()).toHaveLength(before);
  });

  it("чужое предложение не подтвердить; просроченное — тоже", async () => {
    const before = (await methods()).length;
    await runAssistant(input({ model: proposeCard(), text: "Добавь карту" }));
    const other = scriptedAgentModel([{ text: "Нечего." }]);
    await runAssistant(input({ model: other, actor: "admin:mgr", role: "manager", text: "Да" }));
    expect(await methods()).toHaveLength(before);

    const later = new Date(Date.now() + 11 * 60_000);
    const late = scriptedAgentModel([{ text: "Нечего." }]);
    await runAssistant(input({ model: late, text: "Да", now: later }));
    expect(late.requests).toHaveLength(1);
    expect(await methods()).toHaveLength(before);
  });

  it("рассылка: два «Да» сразу — одна рассылка с ключом «один раз»", async () => {
    const calls: { funnelId: string; runId: string }[] = [];
    const services = {
      broadcast: async (i: { funnelId: string; runId: string }) => {
        calls.push(i);
        return { ok: true, sent: 3 };
      },
    };
    const propose = scriptedAgentModel([
      { toolCalls: [{ id: "b1", name: "broadcast", input: { funnel_id: "f-1" } }] },
      { text: "Разошлю «Скидки» всем покупателям." },
    ]);
    const r1 = await runAssistant(input({ model: propose, text: "Разошли скидки", services }));
    expect(r1).toMatchObject({ confirm: { action: "broadcast" } });
    expect(calls).toEqual([]);

    const fallback = () => scriptedAgentModel([{ text: "Нечего." }]);
    const [a, b] = await Promise.all([
      runAssistant(input({ model: fallback(), text: "Да", services })),
      runAssistant(input({ model: fallback(), text: "да", services })),
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.funnelId).toBe("f-1");
    expect(calls[0]!.runId).toMatch(/^assistant-aaaaaaaa-\d+$/);
    const ran = [a, b].filter(
      (r) => r.kind === "reply" && r.actions.some((x) => x.name === "broadcast" && x.ok),
    );
    expect(ran).toHaveLength(1);
  });

  it("наблюдатель не может даже предложить", async () => {
    const r = await runAssistant(
      input({ model: proposeCard(), role: "viewer", actor: "admin:view", text: "Добавь карту" }),
    );
    expect(r).toMatchObject({
      kind: "reply",
      actions: [{ name: "save_payment_method", ok: false }],
    });
    expect(r.kind === "reply" && r.confirm).toBeFalsy();
    const open = await pg.query("select 1 from v4.assistant_pending where actor = 'admin:view'");
    expect(open.rows).toEqual([]);
  });

  it("кнопка под старым предложением не подтверждает новое (21.8, 098)", async () => {
    const actor = "tg:5021";
    const before = (await methods()).length;
    const first = await runAssistant(input({ model: proposeCard(), actor, text: "Добавь карту" }));
    const second = await runAssistant(input({ model: proposeCard(), actor, text: "Нет, другую" }));
    if (first.kind !== "reply" || second.kind !== "reply") throw new Error("нет ответа");
    const oldId = first.confirm?.id;
    const newId = second.confirm?.id;
    expect(oldId).toBeGreaterThan(0);
    expect(newId).toBeGreaterThan(oldId!);

    const stale = await runAssistant(
      input({ model: scriptedAgentModel([]), actor, text: "yes", proposalId: oldId! }),
    );
    expect(stale).toMatchObject({ kind: "reply", text: expect.stringContaining("неактуально") });
    expect(await methods()).toHaveLength(before);
    const open = await pg.query<{ id: number }>(
      "select id::int from v4.assistant_pending where actor = $1 and decided_at is null",
      [actor],
    );
    expect(open.rows).toEqual([{ id: newId }]);

    const done = await runAssistant(
      input({ model: scriptedAgentModel([]), actor, text: "yes", proposalId: newId! }),
    );
    expect(done).toMatchObject({ kind: "reply", text: expect.stringContaining("Готово") });
    expect(await methods()).toHaveLength(before + 1);
  });
});
