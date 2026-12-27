import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { QuickModel } from "@/core/builder/ai/call.server";
import type { TenantContext } from "@/core/tenant/resolve.server";

/** ИИ в конструкторе: оплата с ИИ-баланса, доступ по подписке. Вместо модели записанные ответы. */
const h = vi.hoisted(() => ({
  db: null as unknown,
  expiresAt: "2099-01-01T00:00:00Z" as string | null,
}));
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => h.db }));
vi.mock("@/core/ai/client.server", () => ({ platformAiKey: () => "test-key" }));
vi.mock("@/app/operator/billing-payments.server", () => ({
  subscriptionExpiresAt: async () => h.expiresAt,
}));

const { changeTone, translateTexts } = await import("./builder-ai.server");

const BOT = "11111111-1111-1111-1111-111111111111";
function setup(usd = 5, settings: Record<string, unknown> = {}) {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings = [
    {
      bot_id: BOT,
      key: "ai_balance",
      value: JSON.stringify({ usd, low: false, empty: false }),
      updated_at: "2026-12-25T00:00:00.000Z",
    },
  ];
  db.tables.zernio_logs = [];
  h.db = db;
  const ctx = {
    db,
    timezone: "Asia/Almaty",
    tenant: {
      id: BOT,
      name: "Салон",
      settings: { served_by: "v2", builder_on: true, ...settings },
      modules: {},
      status: "active",
    },
  } as unknown as TenantContext;
  const balance = () =>
    JSON.parse(String(db.tables.app_settings!.find((r) => r.key === "ai_balance")!.value)).usd;
  return { ctx, balance };
}
const says = (text: string, usd = 0.01, stop = "end_turn") =>
  vi.fn<QuickModel>(async () => ({ text, usd, stop }));
const ask = { from: "ru" as const, to: ["en" as const], texts: [{ id: "a", text: "Привет" }] };

beforeEach(() => {
  h.expiresAt = "2099-01-01T00:00:00Z";
});

describe("перевод и тон", () => {
  it("переводит и списывает цену ответа, а не бронь", async () => {
    const { ctx, balance } = setup();
    const model = says('{"texts":[{"n":0,"en":"Hi"}]}');
    expect(await translateTexts(ctx, ask, model)).toEqual({
      ok: true,
      got: [{ id: "a", text: { en: "Hi" } }],
    });
    expect(model).toHaveBeenCalledTimes(1);
    expect(balance()).toBeLessThan(5);
    expect(balance()).toBeGreaterThan(4.95);
  });
  it("бесплатная неделя: модель не зовём, денег не берём", async () => {
    const { ctx, balance } = setup(5, { billing: { trial_until: "2099-12-30" } });
    h.expiresAt = null;
    const model = says("{}");
    expect(await translateTexts(ctx, ask, model)).toEqual({ ok: false, why: "trial" });
    expect(await changeTone(ctx, { text: "Привет", tone: "warmer" }, model)).toEqual({
      ok: false,
      why: "trial",
    });
    expect(model).not.toHaveBeenCalled();
    expect(balance()).toBe(5);
  });
  it("баланса не хватает: модель не зовём", async () => {
    const model = says("{}");
    expect(await translateTexts(setup(0.01).ctx, ask, model)).toEqual({ ok: false, why: "short" });
    expect(model).not.toHaveBeenCalled();
  });
  it("модель упала: бронь вернулась, вызов не повторяли", async () => {
    const { ctx, balance } = setup();
    const model = vi.fn<QuickModel>(async () => {
      throw new Error("сеть");
    });
    expect(await changeTone(ctx, { text: "Привет", tone: "shorter" }, model)).toEqual({
      ok: false,
      why: "model",
    });
    expect(model).toHaveBeenCalledTimes(1);
    expect(balance()).toBe(5);
  });
  it("отказ и обрыв ответа — не текст, но оплачены", async () => {
    const { ctx, balance } = setup();
    for (const stop of ["refusal", "max_tokens"])
      expect(
        await changeTone(
          ctx,
          { text: "Привет", tone: "shorter" },
          says('{"text":"Хай"}', 0.01, stop),
        ),
      ).toEqual({ ok: false, why: "model" });
    expect(balance()).toBeLessThan(5);
  });
  it("тон: потеряла подстановку — «lost»", async () => {
    const { ctx } = setup();
    expect(
      await changeTone(ctx, { text: "{name}, ждём", tone: "warmer" }, says('{"text":"Ждём!"}')),
    ).toEqual({ ok: false, why: "lost" });
  });
});
