import { afterEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import { aiClient, platformAiConfigured, platformAiKey } from "./client.server";

const reply = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-sonnet-5",
  content: [{ type: "text", text: "Привет" }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 5, output_tokens: 2 },
};

function stubFetch() {
  const calls: { url: string; body: Record<string, unknown>; headers: Headers }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body)),
        headers: new Headers(init?.headers),
      });
      return new Response(JSON.stringify(reply), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return calls;
}

async function ask(apiKey: string) {
  return aiClient({ apiKey, maxRetries: 0, timeout: 5_000 }).messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 10,
    messages: [{ role: "user", content: "привет" }],
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  setEnvForTests(undefined);
});

describe("aiClient", () => {
  it("с ключом шлюза запрос уходит в Vercel AI Gateway с именем модели шлюза", async () => {
    setEnvForTests({ AI_GATEWAY_API_KEY: "gw-key", ANTHROPIC_API_KEY: "sk-old" });
    const calls = stubFetch();
    expect(platformAiKey()).toBe("gw-key");
    const res = await ask(platformAiKey()!);
    expect(res.content[0]).toMatchObject({ type: "text", text: "Привет" });
    expect(res.usage.input_tokens).toBe(5);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://ai-gateway.vercel.sh/v1/messages");
    expect(calls[0]!.body.model).toBe("anthropic/claude-haiku-4.5");
    expect(calls[0]!.headers.get("x-api-key")).toBe("gw-key");
  });

  it("без ключа шлюза — напрямую в Anthropic, модель как есть", async () => {
    setEnvForTests({ ANTHROPIC_API_KEY: "sk-direct" });
    const calls = stubFetch();
    expect(platformAiKey()).toBe("sk-direct");
    await ask(platformAiKey()!);
    expect(calls[0]!.url).toBe("https://api.anthropic.com/v1/messages");
    expect(calls[0]!.body.model).toBe("claude-haiku-4-5-20251001");
  });

  it("чужой ключ (прогон экзамена) идёт напрямую, даже когда шлюз задан", async () => {
    setEnvForTests({ AI_GATEWAY_API_KEY: "gw-key" });
    const calls = stubFetch();
    await ask("sk-eval");
    expect(calls[0]!.url).toBe("https://api.anthropic.com/v1/messages");
  });

  it("нет ни одного ключа — ИИ не настроен", () => {
    setEnvForTests({});
    expect(platformAiKey()).toBeUndefined();
    expect(platformAiConfigured()).toBe(false);
  });
});
