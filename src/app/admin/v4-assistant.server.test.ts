import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { scriptedAgentModel } from "@/v4/agent/model";
import { listPromos } from "@/v4/core/promo";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { askV4Assistant } from "./v4-assistant.server";

/**
 * Помощник в панели v4: магазин не на v4 — помощника нет; модель на стоянке —
 * «выключен»; роль из сессии: наблюдатель спрашивает, но не меняет; менеджер
 * меняет, и в журнале канал «панель»; реквизиты — только предложение с «Да».
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a053";
let pg: PGlite;
const ctxOf = (served: string) =>
  ({
    tenant: { id: A, settings: { served_by: served }, modules: { coupons: true } },
    secrets: { telegramToken: () => "" },
  }) as unknown as TenantContext;
const deps = () => ({
  db: pgliteV4(pg, { botId: A }),
  walletDb: pgliteV4(pg),
  markupBp: async () => 2500,
});
const ask = { lang: "ru" as const, actor: "admin:karim" };

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  await pg.query("select v4.ai_credit($1, 'topup', 5000000, 'тест', 'operator')", [A]);
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("помощник в панели v4", () => {
  it("магазина нет в v4 — нет помощника; модель на стоянке — выключен", async () => {
    const none = "cccccccc-0000-4000-8000-00000000c053";
    expect(
      await askV4Assistant(
        { ...ctxOf("v2"), tenant: { id: none, settings: {}, modules: {} } } as never,
        { ...ask, role: "owner", text: "Привет" },
        { ...deps(), db: pgliteV4(pg, { botId: none }) },
      ),
    ).toEqual({ state: "not_v4" });
    expect(
      await askV4Assistant(ctxOf("v4"), { ...ask, role: "owner", text: "Привет" }, deps()),
    ).toEqual({ state: "off" });
  });

  it("наблюдатель: промокод не создаётся; менеджер: создан, канал «панель»", async () => {
    const tryPromo = () =>
      scriptedAgentModel([
        {
          toolCalls: [
            {
              id: "p",
              name: "create_promo",
              input: { code: "PANEL10", kind: "percent", value: 10 },
            },
          ],
        },
        { text: "Готово." },
      ]);
    const viewer = await askV4Assistant(
      ctxOf("v4"),
      { ...ask, role: "viewer", text: "Сделай PANEL10" },
      { ...deps(), model: tryPromo() },
    );
    expect(viewer).toMatchObject({
      state: "reply",
      actions: [{ name: "create_promo", ok: false }],
    });
    expect(await listPromos(pgliteV4(pg, { botId: A }), A)).toEqual([]);

    const manager = await askV4Assistant(
      ctxOf("v4"),
      { ...ask, role: "manager", text: "Сделай PANEL10" },
      { ...deps(), model: tryPromo() },
    );
    expect(manager).toMatchObject({
      state: "reply",
      actions: [{ name: "create_promo", ok: true }],
    });
    const log = await pg.query<{ channel: string; actor: string }>(
      "select channel, actor from v4.assistant_log where bot_id = $1",
      [A],
    );
    expect(log.rows).toEqual([{ channel: "panel", actor: "admin:karim" }]);
  });

  it("реквизиты из панели: ответ с кнопкой «Да», ничего не записано", async () => {
    const model = scriptedAgentModel([
      {
        toolCalls: [
          {
            id: "m",
            name: "save_payment_method",
            input: { kind: "transfer", country: "KZ", currency: "KZT", details: "4400 0001" },
          },
        ],
      },
      { text: "Добавлю карту." },
    ]);
    const r = await askV4Assistant(
      ctxOf("v4"),
      { ...ask, role: "owner", text: "Добавь карту" },
      { ...deps(), model },
    );
    expect(r).toMatchObject({ state: "reply", confirm: true });
    const methods = await pg.query("select 1 from v4.payment_methods where bot_id = $1", [A]);
    expect(methods.rows).toEqual([]);
  });
});
