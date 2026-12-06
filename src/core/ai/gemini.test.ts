import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fromGeminiResponse,
  geminiFetch,
  geminiModelId,
  signatureOf,
  toGeminiRequest,
  toolUseId,
} from "./gemini";

describe("geminiModelId", () => {
  it("снимает префикс провайдера", () => {
    expect(geminiModelId("google/gemini-3.5-flash")).toBe("gemini-3.5-flash");
    expect(geminiModelId("gemini-3.5-flash")).toBe("gemini-3.5-flash");
  });
});

describe("подпись мысли в id вызова", () => {
  it("возвращается из id без потерь", () => {
    const sig = "EsgJCsUJAVjV+B3t/NCP==";
    const id = toolUseId(sig, 0);
    expect(id).toMatch(/^gm\.[A-Za-z0-9_.~-]+$/);
    expect(signatureOf(id)).toBe(sig);
  });
  it("нет подписи — нет и в id", () => {
    expect(signatureOf(toolUseId(undefined, 1))).toBeUndefined();
    expect(signatureOf("toolu_123")).toBeUndefined();
  });
});

describe("toGeminiRequest", () => {
  it("system, роли, инструменты и выбор инструмента", () => {
    const out = toGeminiRequest({
      model: "claude-sonnet-5",
      max_tokens: 300,
      temperature: 0.2,
      thinking: { type: "disabled" },
      system: [{ type: "text", text: "Ты продавец", cache_control: { type: "ephemeral" } }],
      tools: [
        { name: "search", description: "Поиск", input_schema: { type: "object", properties: {} } },
      ],
      tool_choice: { type: "tool", name: "search" },
      messages: [
        { role: "user", content: "Сколько стоит?" },
        {
          role: "assistant",
          content: [
            { type: "text", text: "Ищу" },
            { type: "tool_use", id: toolUseId("SIG", 0), name: "search", input: { q: "x" } },
          ],
        },
        {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "will-be-replaced",
              content: [{ type: "text", text: "5000" }],
            },
          ],
        },
      ],
    });
    expect(out.systemInstruction).toEqual({ parts: [{ text: "Ты продавец" }] });
    expect(out.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: "search",
            description: "Поиск",
            parametersJsonSchema: { type: "object", properties: {} },
          },
        ],
      },
    ]);
    expect(out.toolConfig).toEqual({
      functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["search"] },
    });
    const contents = out.contents as { role: string; parts: Record<string, unknown>[] }[];
    expect(contents.map((c) => c.role)).toEqual(["user", "model", "user"]);
    expect(contents[1]!.parts[1]).toEqual({
      functionCall: { name: "search", args: { q: "x" } },
      thoughtSignature: "SIG",
    });
    expect(out.generationConfig).toMatchObject({ temperature: 0.2 });
    expect((out.generationConfig as { maxOutputTokens: number }).maxOutputTokens).toBeGreaterThan(
      300,
    );
    expect(JSON.stringify(out)).not.toContain("cache_control");
  });

  it("результат инструмента находит имя по id вызова", () => {
    const id = toolUseId(undefined, 0);
    const out = toGeminiRequest({
      max_tokens: 10,
      messages: [
        { role: "user", content: "a" },
        { role: "assistant", content: [{ type: "tool_use", id, name: "price", input: {} }] },
        {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: id, content: "нет", is_error: true }],
        },
      ],
    });
    const contents = out.contents as { parts: Record<string, unknown>[] }[];
    expect(contents[2]!.parts[0]).toEqual({
      functionResponse: { name: "price", response: { error: "нет" } },
    });
  });

  it("картинка base64 и подряд идущие сообщения одной роли", () => {
    const out = toGeminiRequest({
      max_tokens: 10,
      messages: [
        { role: "user", content: "чек" },
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } },
          ],
        },
      ],
    });
    expect(out.contents).toEqual([
      {
        role: "user",
        parts: [{ text: "чек" }, { inlineData: { mimeType: "image/png", data: "AAA" } }],
      },
    ]);
  });

  it("tool_choice none и без инструментов", () => {
    const out = toGeminiRequest({
      max_tokens: 10,
      tools: [{ name: "a", input_schema: { type: "object" } }],
      tool_choice: { type: "none" },
      messages: [{ role: "user", content: "x" }],
    });
    expect(out.toolConfig).toEqual({ functionCallingConfig: { mode: "NONE" } });
    expect(
      toGeminiRequest({ max_tokens: 10, messages: [{ role: "user", content: "x" }] }).tools,
    ).toBeUndefined();
  });
});

describe("fromGeminiResponse", () => {
  it("текст, вызов инструмента и расход", () => {
    const msg = fromGeminiResponse(
      {
        responseId: "r1",
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                { text: "думаю", thought: true },
                { text: "Сейчас " },
                { text: "посмотрю" },
                { functionCall: { name: "search", args: { q: "плед" } }, thoughtSignature: "S1" },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 5 },
      },
      "google/gemini-3.5-flash",
    );
    expect(msg.stop_reason).toBe("tool_use");
    const content = msg.content as Record<string, unknown>[];
    expect(content[0]).toEqual({ type: "text", text: "Сейчас посмотрю" });
    expect(content[1]).toMatchObject({ type: "tool_use", name: "search", input: { q: "плед" } });
    expect(signatureOf(content[1]!.id)).toBe("S1");
    expect(msg.usage).toEqual({
      input_tokens: 100,
      output_tokens: 25,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    });
  });

  it("обрезка по лимиту — max_tokens", () => {
    const msg = fromGeminiResponse(
      { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "x" }] } }] },
      "m",
    );
    expect(msg.stop_reason).toBe("max_tokens");
  });
});

describe("geminiFetch через Anthropic SDK", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("SDK получает Message, запрос ушёл в generateContent с ключом", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({
            candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Привет!" }] } }],
            usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );
    const client = new Anthropic({
      apiKey: "gemini",
      baseURL: "https://gemini.invalid",
      maxRetries: 0,
      fetch: geminiFetch({ model: "google/gemini-3.5-flash", apiKey: "KEY" }),
    });
    const res = await client.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 50,
      messages: [{ role: "user", content: "Привет" }],
    });
    expect(res.content).toEqual([{ type: "text", text: "Привет!" }]);
    expect(res.usage.input_tokens).toBe(3);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain("/models/gemini-3.5-flash:generateContent");
    expect((calls[0]!.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("KEY");
  });

  it("ошибка Google — ошибка SDK с тем же статусом", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { message: "Quota exceeded. Please retry in 13.425226954s." },
            }),
            {
              status: 429,
              headers: { "content-type": "application/json" },
            },
          ),
      ),
    );
    const client = new Anthropic({
      apiKey: "gemini",
      baseURL: "https://gemini.invalid",
      maxRetries: 0,
      fetch: geminiFetch({ model: "google/gemini-3.5-flash", apiKey: "KEY" }),
    });
    await expect(
      client.messages.create({
        model: "claude-sonnet-5",
        max_tokens: 5,
        messages: [{ role: "user", content: "x" }],
      }),
    ).rejects.toMatchObject({
      status: 429,
      headers: expect.objectContaining({ get: expect.any(Function) }),
    });
    const response = await geminiFetch({ model: "gemini-3.5-flash", apiKey: "KEY" })(
      "https://gemini.invalid/v1/messages",
      { body: "{}" },
    );
    expect(response.headers.get("retry-after")).toBe("13.425226954");
  });
});
