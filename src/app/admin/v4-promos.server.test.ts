import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { createV4Promo, loadV4Promos, toggleV4Promo } from "./v4-promos.server";

/**
 * «Промокоды (v4)» (047): продавец создаёт код (фиксированная сумма — из целых
 * денег в минорные, валюта магазина), видит его в списке, выключает; чужой магазин
 * кодов не видит; схема не открыта — «не подключена», магазина нет — «не перенесён».
 */
const A = "aaaaaaaa-0000-4000-8000-0000000047a2";
const B = "bbbbbbbb-0000-4000-8000-0000000047b2";
let pg: PGlite;
const ctxOf = (id: string) => ({ tenant: { id } }) as unknown as TenantContext;
const base = { maxUses: null, oncePerBuyer: false, expiresAt: null, by: "admin:test" };

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("промокоды в панели v4", () => {
  it("создать процент и сумму, список, выключить; чужой магазин пуст", async () => {
    const db = pgliteV4(pg, { botId: A });
    expect(
      await createV4Promo(ctxOf(A), { ...base, code: "vesna", kind: "percent", value: 15 }, db),
    ).toMatchObject({ ok: true });
    expect(
      await createV4Promo(ctxOf(A), { ...base, code: "MINUS500", kind: "fixed", value: 500 }, db),
    ).toMatchObject({ ok: true });
    expect(
      await createV4Promo(ctxOf(A), { ...base, code: "VESNA", kind: "percent", value: 5 }, db),
    ).toEqual({ ok: false, reason: "taken" });
    const view = await loadV4Promos(ctxOf(A), db);
    expect(view.state).toBe("ready");
    if (view.state !== "ready") return;
    const fixed = view.rows.find((r) => r.code === "MINUS500")!;
    expect(fixed).toMatchObject({ kind: "fixed", value: 50_000, currency: "KZT", used: 0 });
    expect(view.rows.find((r) => r.code === "VESNA")).toMatchObject({ value: 15, currency: null });
    expect(await toggleV4Promo(ctxOf(A), { id: fixed.id, active: false }, db)).toEqual({
      ok: true,
    });
    const after = await loadV4Promos(ctxOf(A), db);
    if (after.state === "ready")
      expect(after.rows.find((r) => r.code === "MINUS500")?.active).toBe(false);
    // Чужой магазин: ни списка, ни выключения чужого кода.
    const other = pgliteV4(pg, { botId: B });
    expect(await loadV4Promos(ctxOf(B), other)).toEqual({ state: "ready", rows: [] });
    expect(await toggleV4Promo(ctxOf(B), { id: fixed.id, active: true }, other)).toEqual({
      ok: false,
    });
  });

  it("схема не открыта — not_connected; магазина нет — no_shop", async () => {
    const closed: V4Db = {
      call: async () => {
        throw new Error("The schema must be one of the following: public");
      },
    };
    expect(await loadV4Promos(ctxOf(A), closed)).toEqual({ state: "not_connected" });
    const none = pgliteV4(pg, { botId: "cccccccc-0000-4000-8000-0000000047c2" });
    expect(await loadV4Promos(ctxOf("cccccccc-0000-4000-8000-0000000047c2"), none)).toEqual({
      state: "no_shop",
    });
  });
});
