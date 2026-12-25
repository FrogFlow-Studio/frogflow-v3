import type Anthropic from "@anthropic-ai/sdk";

/**
 * Модель помощника за интерфейсом. В тестах — записанный сценарий (`scriptedAgentModel`):
 * живую модель тесты не зовут (Яков 27.11: без ключа). В проде — Anthropic
 * (`anthropicAgentModel` ниже). Промпт — блоками: неизменный (общий кэш на все
 * помощники), магазин или пульт (кэш), разговор.
 */

export type ToolCall = { id: string; name: string; input: Record<string, unknown> };

export type AgentTurn = {
  text: string;
  toolCalls: ToolCall[];
  /**
   * Ответ модели блоками как есть (с размышлениями). Opus 5.5 проверяет, что
   * блоки thinking вернулись внутри круга без изменений; без них — собираем
   * из text и toolCalls (записанные сценарии тестов).
   */
  content?: Anthropic.ContentBlockParam[];
  /** refusal — модель отказалась (классификатор): ответ человеку без текста модели. */
  stopReason?: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Цена API без наценки, микродоллары. */
  costMicroUsd: number;
};

/** cache: "1h" — общий для всех магазинов блок (правила и каталог функций), кэш на час. */
export type SystemBlock = { text: string; cache: boolean | "1h" };

export type AgentRequest = {
  system: SystemBlock[];
  messages: Anthropic.MessageParam[];
  tools: Anthropic.Tool[];
  /** none — последний круг и повтор после проверки: только текст. */
  toolChoice: "auto" | "none";
  signal: AbortSignal;
  /** Предел ответа вместе с размышлениями; без него — MAX_TOKENS. */
  maxTokens?: number;
  /** Глубина размышлений вместо обычной для модели (modelParams). */
  effort?: "low" | "medium" | "high";
  /** Текст ответа по мере печати (поток): человек видит его до конца хода. */
  onText?: (delta: string) => void;
};

export type AgentModel = { turn(req: AgentRequest): Promise<AgentTurn> };

/** Перегрузка или лимит API (429, 529): один повтор допустим — это вызов модели, не отправка. */
export class ModelBusyError extends Error {
  override name = "ModelBusyError";
}

export function isModelBusy(e: unknown): boolean {
  if (e instanceof ModelBusyError) return true;
  const status = (e as { status?: unknown } | null)?.status;
  return status === 429 || status === 529;
}

export type ScriptedTurn = Partial<AgentTurn> | { throws: unknown };

/** Записанный сценарий: каждый вызов отдаёт следующий ход; запросы сохраняются. */
export function scriptedAgentModel(turns: ScriptedTurn[]): AgentModel & {
  requests: AgentRequest[];
} {
  const requests: AgentRequest[] = [];
  let i = 0;
  return {
    requests,
    async turn(req) {
      requests.push({ ...req, messages: structuredClone(req.messages) });
      const t = turns[i++];
      if (!t) throw new Error(`scriptedAgentModel: ход ${i} не записан`);
      if ("throws" in t) throw t.throws;
      // Как поток настоящей модели: текст хода уходит в onText до конца хода.
      if (t.text) req.onText?.(t.text);
      return {
        text: t.text ?? "",
        toolCalls: t.toolCalls ?? [],
        model: t.model ?? "scripted",
        inputTokens: t.inputTokens ?? 1000,
        outputTokens: t.outputTokens ?? 100,
        costMicroUsd: t.costMicroUsd ?? 4000,
        ...(t.content ? { content: t.content } : {}),
        ...(t.stopReason ? { stopReason: t.stopReason } : {}),
      };
    },
  };
}

/**
 * Модель помощника: Opus 5.5 (решение Якова 19.12) — ему держать в памяти сотни
 * функций панели и доводить просьбу до конца. Размышления у неё всегда
 * включены; глубину задаёт effort (modelParams), принудительный инструмент — 400.
 */
export const ASSISTANT_MODEL = "claude-opus-5-5";
const CALL_TIMEOUT_MS = 90_000;
/** С запасом на размышления: без потока SDK допускает до ~21 тыс. */
const MAX_TOKENS = 16_000;

/** Последний блок последней реплики — точка кэша на 5 минут: круги одного запроса читают историю из кэша. */
export function withHistoryCache(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const last = messages.at(-1);
  if (!last) return messages;
  const blocks: Anthropic.ContentBlockParam[] =
    typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...last.content];
  const tail = blocks.at(-1);
  if (!tail || tail.type === "thinking" || tail.type === "redacted_thinking") return messages;
  blocks[blocks.length - 1] = { ...tail, cache_control: { type: "ephemeral" } };
  return [...messages.slice(0, -1), { role: last.role, content: blocks }];
}

/** Запасная модель при отказе Opus 5.5 (классификатор): сервер сам повторяет запрос другой моделью. */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

type Block = { type: string; [k: string]: unknown };

/**
 * Ответ после смены модели на лету: до последнего блока fallback остаются
 * только текст и сам блок (размышления и вызовы отказавшей модели назад не
 * отдаются, их вызовы не выполняются), после него — всё как есть.
 */
export function echoAfterFallback(content: Block[]): { echo: Block[]; live: Block[] } {
  const cut = content.map((b) => b.type).lastIndexOf("fallback");
  if (cut < 0) return { echo: content, live: content };
  const before = content.slice(0, cut).filter((b) => b.type === "text" || b.type === "fallback");
  return { echo: [...before, ...content.slice(cut)], live: content.slice(cut + 1) };
}

type Usage = Parameters<typeof import("@/core/consultant/engine.server").callUsd>[1];
type Iteration = Usage & { type?: string; model?: string | null };

/**
 * Цена хода по всем попыткам (usage.iterations): отказавшая модель и запасная —
 * каждая по своей цене. Без iterations — по общему usage и модели ответа.
 */
export function turnUsd(
  callUsd: (model: string, u: Usage) => number,
  model: string,
  usage: Usage & { iterations?: Iteration[] | null },
): number {
  const its = (usage.iterations ?? []).filter(
    (i) => i.type === "message" || i.type === "fallback_message",
  );
  if (!its.length) return callUsd(model, usage);
  return its.reduce((sum, i) => sum + callUsd(i.model || model, i), 0);
}

/**
 * Модель на Anthropic (общий aiClient: шлюз и обходы действуют и здесь).
 * Поток (stream): текст ответа уходит человеку по мере печати, длинный ход не
 * упирается в тайм-аут. Отказ модели (refusal) — запасная модель на сервере
 * Anthropic (fallbacks: "default"); через шлюз беты нет — без запасной.
 */
export async function anthropicAgentModel(
  apiKey: string,
  model = ASSISTANT_MODEL,
): Promise<AgentModel> {
  const { aiClient, viaGateway } = await import("@/core/ai/client.server");
  const { modelParams } = await import("@/core/ai/pure");
  const { callUsd } = await import("@/core/consultant/engine.server");
  const client = aiClient({ apiKey, maxRetries: 0, timeout: CALL_TIMEOUT_MS });
  const params = modelParams(model);
  const fallbacks = !viaGateway(apiKey) && /^claude-/.test(model);
  return {
    async turn(req) {
      const { previewReadonly } = await import("@/lib/preview");
      if (previewReadonly()) throw new Error("assistant: предпросмотр, модель выключена");
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: req.maxTokens ?? MAX_TOKENS,
          ...params,
          ...(req.effort && "output_config" in params
            ? { output_config: { effort: req.effort } }
            : {}),
          ...(fallbacks ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
          system: req.system.map((b) => ({
            type: "text" as const,
            text: b.text,
            ...(b.cache === "1h"
              ? { cache_control: { type: "ephemeral" as const, ttl: "1h" as const } }
              : b.cache
                ? { cache_control: { type: "ephemeral" as const } }
                : {}),
          })),
          messages: withHistoryCache(
            req.messages,
          ) as unknown as import("@anthropic-ai/sdk/resources/beta/messages/messages").BetaMessageParam[],
          // Без инструментов tool_choice API не принимает.
          ...(req.tools.length ? { tools: req.tools, tool_choice: { type: req.toolChoice } } : {}),
        },
        { signal: req.signal },
      );
      if (req.onText) stream.on("text", (delta) => req.onText?.(delta));
      const res = await stream.finalMessage();
      const { echo, live } = echoAfterFallback(res.content as unknown as Block[]);
      const served = res.model || model;
      return {
        text: live
          .filter((b) => b.type === "text")
          .map((b) => String(b.text ?? ""))
          .join("\n")
          .trim(),
        toolCalls: live
          .filter((b) => b.type === "tool_use")
          .map((b) => ({
            id: String(b.id),
            name: String(b.name),
            input: (b.input ?? {}) as Record<string, unknown>,
          })),
        // Блоки как пришли (с размышлениями) — для следующего круга того же запроса.
        content: echo as unknown as Anthropic.ContentBlockParam[],
        stopReason: res.stop_reason ?? undefined,
        model: served,
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
        costMicroUsd: Math.ceil(
          turnUsd(callUsd, served, res.usage as unknown as Parameters<typeof turnUsd>[2]) *
            1_000_000,
        ),
      };
    },
  };
}
