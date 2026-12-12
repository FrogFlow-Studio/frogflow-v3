import { describe, expect, it } from "vitest";
import { callUsd, isPricedModel, knownModelUsd, modelPrice } from "./price";

const M = 1_000_000;

describe("ставки моделей", () => {
  it("Sonnet 5 по точному имени: $2 вход, $10 выход, кеш $4/$2,5, чтение $0,2", () => {
    expect(knownModelUsd("claude-sonnet-5", { input_tokens: M, output_tokens: 0 })).toBeCloseTo(2);
    expect(knownModelUsd("claude-sonnet-5", { input_tokens: 0, output_tokens: M })).toBeCloseTo(10);
    expect(
      knownModelUsd("claude-sonnet-5", {
        input_tokens: 0,
        output_tokens: 0,
        cache_creation_input_tokens: 2 * M,
        cache_creation: { ephemeral_5m_input_tokens: M },
        cache_read_input_tokens: M,
      }),
    ).toBeCloseTo(4 + 2.5 + 0.2);
  });

  it("Haiku 5.5: короткий запрос по $0,1/$0,5, длиннее 100 тыс. — впятеро дороже", () => {
    expect(knownModelUsd("claude-haiku-5-5", { input_tokens: 1000, output_tokens: 0 })).toBeCloseTo(
      0.0001,
    );
    expect(
      knownModelUsd("claude-haiku-5-5", { input_tokens: 200_000, output_tokens: 0 }),
    ).toBeCloseTo(0.1);
  });

  it("неизвестная модель не получает цену соседней: sonnet-5-5, opus, пустое имя", () => {
    for (const m of ["claude-sonnet-5-5", "claude-opus-5-5", "sonnet-5", "", "constructor"]) {
      expect(isPricedModel(m)).toBe(false);
      expect(knownModelUsd(m, { input_tokens: M, output_tokens: M })).toBeNull();
    }
  });

  it("v3 считает по-прежнему: регулярка и та же цена для известных моделей", () => {
    expect(modelPrice("claude-sonnet-5-5")).toEqual(modelPrice("claude-sonnet-5"));
    const u = { input_tokens: 12_345, output_tokens: 678, cache_read_input_tokens: 9_000 };
    for (const m of ["claude-sonnet-5", "claude-haiku-5-5"])
      expect(callUsd(m, u)).toBeCloseTo(knownModelUsd(m, u)!, 12);
  });
});
