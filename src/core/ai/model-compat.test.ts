import { describe, expect, it } from "vitest";
import { forcedToolChoice, modelParams } from "./pure";
import { modelPrice } from "@/core/consultant/engine.server";

describe("совместимость и тарифы моделей Claude 5.6", () => {
  it("claude-sonnet-5-6 не шлёт thinking: disabled и не форсирует tool_choice", () => {
    expect(modelParams("claude-sonnet-5-6")).toEqual({
      thinking: { type: "between_tools" },
      output_config: { effort: "high" },
    });
    expect(forcedToolChoice("claude-sonnet-5-6")).toBe(false);
  });

  it("claude-opus-5-6 использует effort medium, не форсирует tool_choice и тарифицируется $4/$20", () => {
    expect(modelParams("claude-opus-5-6")).toEqual({ output_config: { effort: "medium" } });
    expect(forcedToolChoice("claude-opus-5-6")).toBe(false);
    expect(modelPrice("claude-opus-5-6")).toMatchObject({ in: 4, out: 20 });
  });
});
