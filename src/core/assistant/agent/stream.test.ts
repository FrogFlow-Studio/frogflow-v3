import { afterEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import { callUsd } from "@/core/consultant/engine.server";
import type { CatalogEntry } from "./catalog-types";
import {
  anthropicAgentModel,
  echoAfterFallback,
  FALLBACK_BETA,
  scriptedAgentModel,
  turnUsd,
} from "./model";
import { runAssistant, stepKind, type AssistantDeps, type AssistantEvent } from "./run";

/**
 * Шаг 1 развития помощника (Яков 19.12): ответ потоком, видимые шаги и
 * запасная модель при отказе Opus 5.5. Живая модель не зовётся: ответ Anthropic
 * подставлен на уровне fetch в том виде, в каком он идёт по сети (SSE).
 */

const CATALOG: CatalogEntry[] = [
  {
    name: "productsFn",
    file: "admin/products.functions",
    method: "GET",
    doc: "Список товаров.",
    hint: "",
    input: "z.object({ q: z.string().optional() })",
  },
  {
    name: "editProductFn",
    file: "admin/products.functions",
    method: "POST",
    doc: "Правка товара по частям.",
    hint: "",
    input: "z.object({ id: uuid })",
  },
  {
    name: "deleteProductFn",
    file: "admin/products.functions",
    method: "POST",
    doc: "Удалить товар.",
    hint: "",
    input: "z.object({ id: uuid })",
  },
];

function deps(): AssistantDeps {
  return {
    catalog: CATALOG,
    invoke: vi.fn(async (e: CatalogEntry) =>
      e.name === "productsFn" ? { products: [{ id: "p1", name: "001" }] } : { ok: true },
    ),
    propose: vi.fn(async () => "y1"),
    pay: { hold: vi.fn(async () => "ok" as const), settle: vi.fn(), release: vi.fn() },
  };
}

type Ev = Record<string, unknown>;

/** Ответ Anthropic потоком, как по сети: события SSE. */
function sse(message: Ev, blocks: Ev[]): Response {
  const events: [string, Ev][] = [
    ["message_start", { message: { ...message, content: [], stop_reason: null } }],
  ];
  blocks.forEach((b, index) => {
    if (b.type === "text") {
      events.push(["content_block_start", { index, content_block: { type: "text", text: "" } }]);
      for (const part of String(b.text).split(/(?<= )/))
        events.push(["content_block_delta", { index, delta: { type: "text_delta", text: part } }]);
    } else if (b.type === "tool_use") {
      events.push(["content_block_start", { index, content_block: { ...b, input: {} } }]);
      events.push([
        "content_block_delta",
        { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } },
      ]);
    } else events.push(["content_block_start", { index, content_block: b }]);
    events.push(["content_block_stop", { index }]);
  });
  events.push([
    "message_delta",
    { delta: { stop_reason: message.stop_reason, stop_sequence: null }, usage: message.usage },
  ]);
  events.push(["message_stop", {}]);
  const body = events
    .map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    .join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  setEnvForTests(undefined);
});

describe("ход помощника потоком", () => {
  it("модель Anthropic: поток, запасная модель по умолчанию, текст уходит по мере печати", async () => {
    setEnvForTests({});
    const sent: { body: Ev; beta: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const headers = new Headers(init.headers);
        sent.push({
          body: JSON.parse(String(init.body)) as Ev,
          beta: headers.get("anthropic-beta"),
        });
        return sse(
          {
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: "claude-opus-5-5",
            stop_reason: "end_turn",
            usage: { input_tokens: 1000, output_tokens: 20 },
          },
          [{ type: "text", text: "Цена товара 001 теперь 700 тг." }],
        );
      }),
    );
    const model = await anthropicAgentModel("sk-test");
    const deltas: string[] = [];
    const turn = await model.turn({
      system: [{ text: "правила", cache: "1h" }],
      messages: [{ role: "user", content: "цена 001 = 700" }],
      tools: [],
      toolChoice: "auto",
      signal: new AbortController().signal,
      onText: (d) => deltas.push(d),
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.stream).toBe(true);
    expect(sent[0]!.body.fallbacks).toBe("default");
    expect(sent[0]!.beta).toContain(FALLBACK_BETA);
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.join("")).toBe("Цена товара 001 теперь 700 тг.");
    expect(turn.text).toBe("Цена товара 001 теперь 700 тг.");
    expect(turn.costMicroUsd).toBe(
      Math.ceil(callUsd("claude-opus-5-5", { input_tokens: 1000, output_tokens: 20 }) * 1e6),
    );
  });

  it("отказ Opus 5.5 и ответ запасной модели: вызовы отказавшей не выполняются, цена — по обеим попыткам", async () => {
    setEnvForTests({});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sse(
          {
            id: "msg_2",
            type: "message",
            role: "assistant",
            model: "claude-opus-4-8",
            stop_reason: "tool_use",
            usage: {
              input_tokens: 500,
              output_tokens: 30,
              iterations: [
                { type: "message", model: "claude-opus-5-5", input_tokens: 500, output_tokens: 10 },
                {
                  type: "fallback_message",
                  model: "claude-opus-4-8",
                  input_tokens: 500,
                  output_tokens: 30,
                },
              ],
            },
          },
          [
            { type: "text", text: "Смотрю " },
            { type: "tool_use", id: "t_old", name: "call_function", input: { name: "x" } },
            {
              type: "fallback",
              from: { model: "claude-opus-5-5" },
              to: { model: "claude-opus-4-8" },
            },
            {
              type: "tool_use",
              id: "t_new",
              name: "call_function",
              input: { name: "productsFn", data: { q: "001" } },
            },
          ],
        ),
      ),
    );
    const turn = await (
      await anthropicAgentModel("sk-test")
    ).turn({
      system: [],
      messages: [{ role: "user", content: "найди 001" }],
      tools: [],
      toolChoice: "auto",
      signal: new AbortController().signal,
    });
    expect(turn.toolCalls.map((t) => t.id)).toEqual(["t_new"]);
    expect(turn.model).toBe("claude-opus-4-8");
    // Назад модели: текст и блок смены, без вызова отказавшей модели.
    expect((turn.content ?? []).map((b) => b.type)).toEqual(["text", "fallback", "tool_use"]);
    const both =
      callUsd("claude-opus-5-5", { input_tokens: 500, output_tokens: 10 }) +
      callUsd("claude-opus-4-8", { input_tokens: 500, output_tokens: 30 });
    expect(turn.costMicroUsd).toBe(Math.ceil(both * 1e6));
  });

  it("без смены модели ответ возвращается как есть", () => {
    const content = [
      { type: "thinking", thinking: "", signature: "s" },
      { type: "tool_use", id: "a", name: "show", input: {} },
    ];
    expect(echoAfterFallback(content)).toEqual({ echo: content, live: content });
  });

  it("цена без iterations — по общему usage и модели ответа", () => {
    const u = { input_tokens: 100, output_tokens: 10 };
    expect(turnUsd(callUsd, "claude-opus-5-5", u)).toBe(callUsd("claude-opus-5-5", u));
  });

  it("шаги хода: чтение, запись, «Да», показ — и текст по мере печати", async () => {
    const model = scriptedAgentModel([
      {
        text: "Ищу товар",
        toolCalls: [{ id: "1", name: "call_function", input: { name: "productsFn" } }],
      },
      {
        toolCalls: [
          { id: "2", name: "call_function", input: { name: "editProductFn", data: { id: "p1" } } },
          {
            id: "3",
            name: "call_function",
            input: { name: "deleteProductFn", data: { id: "p1" } },
          },
        ],
      },
      { text: "Готово: цена 700." },
    ]);
    const events: AssistantEvent[] = [];
    const r = await runAssistant(
      {
        scope: "admin",
        model,
        text: "цена 001 = 700",
        history: [],
        lang: "ru",
        about: "Магазин.",
        onEvent: (e) => events.push(e),
      },
      deps(),
    );
    expect(r.kind).toBe("reply");
    expect(events).toEqual([
      { type: "text", delta: "Ищу товар" },
      { type: "step", kind: "read" },
      { type: "step", kind: "write" },
      { type: "step", kind: "yes" },
      { type: "text", delta: "Готово: цена 700." },
    ]);
  });

  it("сломанный получатель событий ход не роняет", async () => {
    const model = scriptedAgentModel([{ text: "Привет." }]);
    const r = await runAssistant(
      {
        scope: "admin",
        model,
        text: "привет",
        history: [],
        lang: "ru",
        about: "Магазин.",
        onEvent: () => {
          throw new Error("окно закрыто");
        },
      },
      deps(),
    );
    expect(r).toMatchObject({ kind: "reply", text: "Привет." });
  });

  it("вид шага по вызову", () => {
    const by = new Map(CATALOG.map((e) => [e.name, e]));
    expect(stepKind({ name: "show", input: {} }, by)).toBe("show");
    expect(stepKind({ name: "find_functions", input: {} }, by)).toBe("search");
    expect(stepKind({ name: "undo", input: {} }, by)).toBe("undo");
    expect(stepKind({ name: "call_function", input: { name: "nope" } }, by)).toBe("search");
  });
});
