import { setEnvForTests } from "@/config/env";
import { transcribeAudio } from "@/core/speech/transcribe.server";
import { advicePrompt, readTips, weakest } from "@/core/builder/ai/advice";
import { templateSpec } from "@/core/builder/build/templates";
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

const { askAi } = await import("@/core/builder/ai/ask.server");
setEnvForTests({});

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

describe("ответы клиентам", () => {
  const who = { id: "1", chatId: "7", step: "ai" };
  const answer = {
    ...who,
    job: "answer" as const,
    question: "Сколько стоит?",
    facts: "Торт 5000 ₸",
    rows: "",
    cut: false,
    talk: [],
    lang: "ru" as const,
  };
  const voice = vi.fn(async () => ({ bytes: new Uint8Array(100), ext: "oga" }));

  it("ответ по сведениям списан с баланса владельца", async () => {
    const { ctx, balance } = setup();
    const model = says('{"known":true,"answer":"Торт стоит 5000 ₸"}', 0.002);
    expect(await askAi(ctx, answer, { voice, model })).toEqual({
      ok: true,
      text: "Торт стоит 5000 ₸",
    });
    expect(balance()).toBeCloseTo(5 - 0.002, 4);
  });

  it("выдуманная цена клиенту не уходит", async () => {
    const model = says('{"known":true,"answer":"Торт стоит 4000 ₸"}');
    expect(await askAi(setup().ctx, answer, { voice, model })).toEqual({
      ok: false,
      why: "unsure",
    });
  });

  it("подписки или денег нет: модель не зовём", async () => {
    const model = says("{}");
    expect(await askAi(setup(0).ctx, answer, { voice, model })).toEqual({
      ok: false,
      why: "short",
    });
    h.expiresAt = null;
    expect(await askAi(setup().ctx, answer, { voice, model })).toMatchObject({ why: "unpaid" });
    expect(model).not.toHaveBeenCalled();
  });

  it("голос: списана длина записи, длинное не слушаем и не скачиваем", async () => {
    const { ctx, balance } = setup();
    const hear = vi.fn(async () => ({ text: "привет", seconds: 60 }));
    const job = { ...who, job: "hear" as const, file: "v" };
    expect(await askAi(ctx, { ...job, seconds: 60 }, { voice, hear })).toEqual({
      ok: true,
      text: "привет",
    });
    expect(balance()).toBeCloseTo(5 - 0.006, 4);
    voice.mockClear();
    expect(await askAi(ctx, { ...job, seconds: 600 }, { voice, hear })).toMatchObject({
      ok: false,
    });
    expect(voice).not.toHaveBeenCalled();
    // Ключа распознавания нет: честный отказ, а не падение.
    expect(await askAi(ctx, job, { voice })).toEqual({ ok: false, why: "model" });
  });

  it("распознавание получает файл с понятным расширением и отдаёт длину", async () => {
    const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const form = init!.body as FormData;
      expect((form.get("file") as File).name).toBe("audio.ogg");
      return Response.json({ text: " Привет ", duration: 12.5 });
    });
    const r = await transcribeAudio(
      { bytes: new Uint8Array(10), ext: "oga" },
      { apiKey: "sk-test", fetchFn: fetchFn as unknown as typeof fetch },
    );
    expect(r).toEqual({ text: "Привет", seconds: 12.5 });
  });
});

describe("совет по отчёту", () => {
  const spec = templateSpec("blank", { locale: "ru", name: "Бот", utcOffset: "+05:00" });
  const step = (id: string, stopped: number, final = false) => ({
    id,
    title: id,
    reached: 50,
    stopped,
    final,
  });

  it("берёт слабые шаги по порядку пути, концы разговора не считает", () => {
    const steps = [step("hello", 5), step("a", 0), step("b", 20), step("end", 30, true)];
    expect(weakest(steps).map((x) => x.id)).toEqual(["hello", "b"]);
    const p = advicePrompt(spec, 50, weakest(steps), "русский");
    expect(p.prompt).toContain("остановились 20");
    expect(p.prompt).toContain("Бот говорит:");
  });

  it("совет привязан к шагу, лишнее и мусор отброшены", () => {
    const steps = [step("hello", 5)];
    const tips = [{ n: 0, text: "Короче" }, { n: 9, text: "Общее" }, { n: 0 }, null];
    expect(readTips(JSON.stringify({ tips }), steps)).toEqual([
      { step: "hello", text: "Короче" },
      { step: null, text: "Общее" },
    ]);
    expect(readTips("нет", steps)).toEqual([]);
  });
});
