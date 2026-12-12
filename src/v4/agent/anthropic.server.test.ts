import { beforeEach, describe, expect, it, vi } from "vitest";

const created: { apiKey: string; maxRetries: number; timeout: number }[] = [];
const calls: { body: Record<string, unknown>; opts: unknown }[] = [];
vi.mock("@/core/ai/client.server", () => ({
  aiClient: (o: { apiKey: string; maxRetries: number; timeout: number }) => {
    created.push(o);
    return {
      messages: {
        create: async (body: Record<string, unknown>, opts: unknown) => {
          calls.push({ body, opts });
          return {
            content: [{ type: "text", text: "Здравствуйте" }],
            usage: { input_tokens: 1_000_000, output_tokens: 0 },
          };
        },
      },
    };
  },
}));
vi.mock("@/lib/preview", () => ({ previewReadonly: () => false }));

const { AGENT_CALL_TIMEOUT_MS, AGENT_MODEL, FAST_AGENT_MODEL, anthropicAgentModel } =
  await import("./anthropic.server");

const req = () => ({
  system: [{ text: "s", cache: false }],
  messages: [{ role: "user" as const, content: "привет" }],
  tools: [],
  toolChoice: "auto" as const,
  signal: new AbortController().signal,
});

describe("модель ядра v4 на общем клиенте ИИ", () => {
  beforeEach(() => {
    created.length = 0;
    calls.length = 0;
  });

  it("клиент — общий aiClient (шлюз и Gemini), без повторов и со своим тайм-аутом", async () => {
    await anthropicAgentModel("k").turn(req());
    expect(created).toEqual([{ apiKey: "k", maxRetries: 0, timeout: AGENT_CALL_TIMEOUT_MS }]);
    expect(AGENT_CALL_TIMEOUT_MS).toBeLessThan(120_000);
    expect(calls[0]!.body.model).toBe(AGENT_MODEL);
  });

  it("цена — по точной ставке модели: Sonnet 5 — $2 за миллион входа", async () => {
    const t = await anthropicAgentModel("k").turn(req());
    expect(t.costMicroUsd).toBe(2_000_000);
    const fast = await anthropicAgentModel("k", FAST_AGENT_MODEL).turn(req());
    expect(fast.costMicroUsd).toBe(500_000); // вход 1 млн у Haiku 5.5 — длинный запрос, $0,5
  });

  it("модель без ставки не запускается, а не платит как соседняя", () => {
    expect(() => anthropicAgentModel("k", "claude-sonnet-5-5")).toThrow();
    expect(created).toEqual([]);
  });
});
