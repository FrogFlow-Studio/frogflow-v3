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
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Цена API без наценки, микродоллары. */
  costMicroUsd: number;
};

export type SystemBlock = { text: string; cache: boolean };

export type AgentRequest = {
  system: SystemBlock[];
  messages: Anthropic.MessageParam[];
  tools: Anthropic.Tool[];
  /** none — последний круг и повтор после проверки: только текст. */
  toolChoice: "auto" | "none";
  signal: AbortSignal;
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
      return {
        text: t.text ?? "",
        toolCalls: t.toolCalls ?? [],
        model: t.model ?? "scripted",
        inputTokens: t.inputTokens ?? 1000,
        outputTokens: t.outputTokens ?? 100,
        costMicroUsd: t.costMicroUsd ?? 4000,
      };
    },
  };
}

/** Модель помощника: Sonnet — ему выбирать из сотен функций панели. */
export const ASSISTANT_MODEL = "claude-sonnet-5";
const CALL_TIMEOUT_MS = 60_000;

/** Модель на Anthropic (общий aiClient: шлюз и обходы действуют и здесь). */
export async function anthropicAgentModel(
  apiKey: string,
  model = ASSISTANT_MODEL,
): Promise<AgentModel> {
  const { aiClient } = await import("@/core/ai/client.server");
  const { modelParams } = await import("@/core/ai/pure");
  const { callUsd } = await import("@/core/consultant/engine.server");
  const client = aiClient({ apiKey, maxRetries: 0, timeout: CALL_TIMEOUT_MS });
  return {
    async turn(req) {
      const { previewReadonly } = await import("@/lib/preview");
      if (previewReadonly()) throw new Error("assistant: предпросмотр, модель выключена");
      const res = await client.messages.create(
        {
          model,
          max_tokens: 2048,
          ...modelParams(model),
          system: req.system.map((b) => ({
            type: "text" as const,
            text: b.text,
            ...(b.cache ? { cache_control: { type: "ephemeral" as const } } : {}),
          })),
          messages: req.messages,
          tools: req.tools,
          tool_choice: { type: req.toolChoice },
        },
        { signal: req.signal },
      );
      return {
        text: res.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim(),
        toolCalls: res.content
          .filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
          .map((b) => ({
            id: b.id,
            name: b.name,
            input: (b.input ?? {}) as Record<string, unknown>,
          })),
        model,
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
        costMicroUsd: Math.ceil(callUsd(model, res.usage) * 1_000_000),
      };
    },
  };
}
