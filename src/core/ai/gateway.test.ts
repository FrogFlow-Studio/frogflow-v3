import { describe, expect, it } from "vitest";
import { gatewayBody, gatewayModel } from "./gateway";

describe("gatewayModel", () => {
  it("переводит имена моделей платформы в имена шлюза", () => {
    expect(gatewayModel("claude-sonnet-5")).toBe("anthropic/claude-sonnet-5");
    expect(gatewayModel("claude-sonnet-5-5")).toBe("anthropic/claude-sonnet-5.5");
    expect(gatewayModel("claude-haiku-5-5")).toBe("anthropic/claude-haiku-5.5");
    expect(gatewayModel("claude-haiku-4-5")).toBe("anthropic/claude-haiku-4.5");
    expect(gatewayModel("claude-haiku-4-5-20251001")).toBe("anthropic/claude-haiku-4.5");
    expect(gatewayModel("claude-opus-5")).toBe("anthropic/claude-opus-5");
  });

  it("уже указанный провайдер не трогает", () => {
    expect(gatewayModel("anthropic/claude-sonnet-5")).toBe("anthropic/claude-sonnet-5");
    expect(gatewayModel("google/gemini-3.8-flash")).toBe("google/gemini-3.8-flash");
  });
});

describe("gatewayBody", () => {
  it("меняет только model, остальное тело как было", () => {
    const body = JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 10,
      system: [{ type: "text", text: "x", cache_control: { type: "ephemeral", ttl: "1h" } }],
      messages: [{ role: "user", content: "привет" }],
    });
    const out = JSON.parse(gatewayBody(body));
    expect(out.model).toBe("anthropic/claude-sonnet-5");
    expect({ ...out, model: "claude-sonnet-5" }).toEqual(JSON.parse(body));
  });

  it("не JSON и тело без model — без изменений", () => {
    expect(gatewayBody("не json")).toBe("не json");
    expect(gatewayBody('{"a":1}')).toBe('{"a":1}');
    expect(gatewayBody("[1]")).toBe("[1]");
  });
});
