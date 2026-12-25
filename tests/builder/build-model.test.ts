import { describe, expect, it } from "vitest";
import { ModelBusyError, scriptedAgentModel, type AgentModel } from "@/core/assistant/agent/model";
import { aiAccess } from "@/core/builder/build/access";
import { newDraft, nextRequest } from "@/core/builder/build/machine";
import { builderModel } from "@/core/builder/build/model.server";
import { diffRows } from "@/core/builder/publish.server";
import { DEFAULT_POLICY } from "@/core/billing/subscription";

const req = nextRequest(newDraft("d", new Date(), "Салон"))!;

describe("вызов модели", () => {
  it("отдаёт текст, причину остановки и цену; правила бота в кэше на час", async () => {
    const m = scriptedAgentModel([{ text: "{}", stopReason: "end_turn", costMicroUsd: 50_000 }]);
    expect(await builderModel(m)(req)).toEqual({ text: "{}", stop: "end_turn", apiUsd: 0.05 });
    expect(m.requests[0]!.system[0]!.cache).toBe("1h");
    expect(m.requests[0]!.tools).toEqual([]);
  });
  it("не успела: берём напечатанное вместе с пробелом на конце, за кусок не списываем", async () => {
    const slow: AgentModel = {
      turn: (r) =>
        new Promise((_, reject) => {
          r.onText?.('{"a":"до ');
          r.signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    };
    expect(await builderModel(slow, 10)(req)).toEqual({
      text: '{"a":"до ',
      stop: "max_tokens",
      apiUsd: 0,
    });
  });
  it("перегрузка — «занята», прочие ошибки наружу", async () => {
    const m = builderModel(
      scriptedAgentModel([{ throws: new ModelBusyError("529") }, { throws: new Error("сеть") }]),
    );
    expect(await m(req)).toBe("busy");
    await expect(m(req)).rejects.toThrow("сеть");
  });
});

describe("кому открыт ИИ", () => {
  const now = new Date("2026-12-25T06:00:00Z");
  const base = {
    aiOn: true,
    suspended: false,
    trialUntil: undefined as string | undefined,
    expiresAt: "2027-01-25T00:00:00Z" as string | null,
    policy: DEFAULT_POLICY,
    now,
  };
  it.each([
    ["подписка", {}, "ok"],
    ["нет ключа", { aiOn: false }, "off"],
    ["пробная неделя", { trialUntil: "2026-12-30", expiresAt: "2026-12-30" }, "trial"],
    [
      "пробная неделя без записанного срока",
      { trialUntil: "2026-12-30", expiresAt: null },
      "trial",
    ],
    [
      "пробная кончилась, отсрочка не открывает",
      { trialUntil: "2026-12-24", expiresAt: "2026-12-24" },
      "trial",
    ],
    ["оплатил во время пробной", { trialUntil: "2026-12-30" }, "ok"],
    ["срок не записан", { expiresAt: null }, "unpaid"],
    ["давно просрочено", { expiresAt: "2026-01-01" }, "unpaid"],
    ["приостановлен", { suspended: true }, "unpaid"],
  ])("%s", (_, over, want) => {
    expect(aiAccess({ ...base, ...over })).toBe(want);
  });
});

describe("изменённые строки таблиц", () => {
  it("новая цена — та же строка, а не удаление с добавлением; порядок полей не важен", () => {
    const d = diffRows(
      [
        { name: "Стрижка", price: 5000 },
        { name: "Маникюр", price: 7000 },
        { name: "Борода", price: 3000 },
      ],
      [
        { price: 6000, name: "Стрижка" },
        { price: 7000, name: "Маникюр" },
        { name: "Укладка", price: 4000 },
      ],
    );
    expect(d.changed).toEqual([
      { from: { name: "Стрижка", price: 5000 }, to: { price: 6000, name: "Стрижка" } },
    ]);
    expect(d.removed).toEqual([{ name: "Борода", price: 3000 }]);
    expect(d.added).toEqual([{ name: "Укладка", price: 4000 }]);
  });
});
