import { describe, expect, it } from "vitest";
import { extractJson } from "@/core/builder/build/json";
import { applyPatch } from "@/core/builder/build/patch";
import { runChecks, runScenario, type Scenario } from "@/core/builder/build/scenarios";
import { SYSTEM } from "@/core/builder/build/prompts";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { BLOCK_PARAMS } from "@/core/builder/spec/block-params";
import { builtinBlocks } from "@/core/builder/engine/blocks";
import { clubSpec } from "./fixtures";
import { salonSpec } from "./salon";

const NOW = "2026-12-25T06:00:00.000Z";

const request: Scenario = {
  name: "Заявка",
  steps: [
    { do: "command", value: "start", expect: "Записать" },
    { do: "press", value: "Записаться" },
    { do: "press_first", expect: "зовут" },
    { do: "send", value: "Асель", expect: "Асель" },
    { do: "send", value: "+77011234567", expect: "Спасибо", expect_owner: "Стрижка, Асель" },
  ],
};

describe("extractJson", () => {
  it("достаёт JSON из обёртки и пояснений, на мусоре отвечает null", () => {
    expect(extractJson('Вот:\n```json\n{"a":[1]}\n```\nготово')).toEqual({ a: [1] });
    expect(extractJson('{"a":')).toBeNull();
    expect(extractJson("нет")).toBeNull();
  });
});

describe("applyPatch", () => {
  it("меняет только названные шаги, null удаляет, остальное не трогает", () => {
    const spec = salonSpec();
    const before = JSON.stringify(spec);
    const out = applyPatch(spec, {
      steps: { done: { type: "end", text: { ru: "Ждём!", kk: "Күтеміз!" } }, operator: null },
    }) as unknown as BotSpec;
    expect(out.steps.done).toEqual({ type: "end", text: { ru: "Ждём!", kk: "Күтеміз!" } });
    expect(out.steps).not.toHaveProperty("operator");
    expect(out.steps.hello).toEqual(spec.steps.hello);
    expect(out.tables).toEqual(spec.tables);
    expect(JSON.stringify(spec)).toBe(before);
  });
  it("правку не того вида не принимает", () => {
    expect(applyPatch(salonSpec(), [])).toBeNull();
    expect(applyPatch(salonSpec(), { steps: "все" })).toBeNull();
  });
});

describe("проверочные разговоры", () => {
  it("заявка доходит до владельца, /start проверен на каждом языке", async () => {
    const r = await runChecks(salonSpec(), [request], NOW);
    expect(r.results.map((x) => [x.name, x.ok])).toEqual([
      ["/start (ru)", true],
      ["/start (kk)", true],
      ["Заявка", true],
    ]);
    expect(r.ok).toBe(true);
  });
  it("без разговоров бот проверенным не считается", async () => {
    expect((await runChecks(salonSpec(), [], NOW)).ok).toBe(false);
  });
  it("говорит, на каком действии и чего не хватило", async () => {
    const r = await runScenario(
      salonSpec(),
      { name: "x", steps: [{ do: "command", value: "start", expect: "Добро пожаловать" }] },
      NOW,
    );
    expect(r).toMatchObject({ ok: false, failure: { step: 1 } });
    expect(r.failure!.reason).toContain("Добро пожаловать");
    expect(r.transcript.join("\n")).toContain("Записаться");
  });
  it("нет такой кнопки — разговор не прошёл, а не упал с ошибкой", async () => {
    const r = await runScenario(
      salonSpec(),
      {
        name: "x",
        steps: [
          { do: "command", value: "start" },
          { do: "press", value: "Купить" },
        ],
      },
      NOW,
    );
    expect(r).toMatchObject({ ok: false, failure: { step: 2 } });
  });
  it("Звёзды: доступ выдан только после оплаты", async () => {
    const r = await runScenario(
      clubSpec(),
      {
        name: "Клуб",
        steps: [
          { do: "command", value: "start" },
          { do: "press", value: "Купить", expect: "отправлен" },
          { do: "pay", expect: "Добро пожаловать" },
        ],
      },
      NOW,
    );
    expect(r.failure).toBeUndefined();
  });
  it("перевод: оплату засчитывает владелец, раньше подтвердить нельзя", async () => {
    const spec = clubSpec();
    spec.steps.bill = {
      type: "block",
      block: "pay.transfer",
      params: {
        product: "club",
        title: { ru: "Клуб" },
        amount: 5000,
        to: "Kaspi +7 701 000 00 00",
      },
      next: "wait",
      onFail: "oops",
    };
    expect(checkSpec(spec).ok).toBe(true);
    const go: Scenario["steps"] = [
      { do: "command", value: "start" },
      { do: "press", value: "Купить", expect: "Kaspi" },
    ];
    const paid = await runScenario(
      spec,
      {
        name: "Перевод",
        steps: [
          ...go,
          { do: "press", value: "Перевод сделан" },
          { do: "owner_confirms", expect: "Добро пожаловать" },
        ],
      },
      NOW,
    );
    expect(paid.failure).toBeUndefined();
    const early = await runScenario(
      spec,
      { name: "Рано", steps: [...go, { do: "owner_confirms" }] },
      NOW,
    );
    expect(early).toMatchObject({ ok: false, failure: { step: 3 } });
  });
});

describe("настройки блоков", () => {
  const withBlock = (block: string, params: Record<string, unknown>) => {
    const s = salonSpec();
    s.steps.notify = { type: "block", block, params, next: "done", onFail: "done" } as never;
    return checkSpec(s);
  };
  it("описаны параметры каждого блока, и каждый попал в подсказку", () => {
    expect(Object.keys(BLOCK_PARAMS).sort()).toEqual(Object.keys(builtinBlocks).sort());
    for (const b of Object.keys(BLOCK_PARAMS)) expect(SYSTEM).toContain(`"${b}"`);
  });
  it("опечатка в параметре — ошибка, а не тихое значение по умолчанию", () => {
    const r = withBlock("booking.slots", { service: "{service}", openAt: "09:00" });
    expect(r).toMatchObject({ ok: false, issues: [{ code: "block_params" }] });
  });
  it("счёт в тенге можно, а подписку с продлением только в Звёздах", () => {
    expect(checkSpec(clubSpec("KZT", 5000)).ok).toBe(true);
    const s = clubSpec("KZT", 5000);
    Object.assign((s.steps.bill as { params: object }).params, { monthly: true });
    expect(checkSpec(s)).toMatchObject({
      ok: false,
      issues: [{ code: "unsupported_payment" }],
    });
  });
  it("каталогу нужна таблица с названием и ценой", () => {
    expect(withBlock("shop.cart", { table: "services" })).toMatchObject({ ok: true });
    expect(withBlock("shop.cart", { table: "requests" }).ok).toBe(false);
  });
  it("слишком длинный для Telegram текст не проходит", () => {
    const s = salonSpec();
    s.steps.done = { type: "end", text: { ru: "я".repeat(4097), kk: "Рахмет" } };
    expect(checkSpec(s)).toMatchObject({ ok: false });
  });
});
