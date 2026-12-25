import { anthropicAgentModel, isModelBusy, type AgentModel } from "@/core/assistant/agent/model";
import { PIECE_TOKENS, type ModelReply, type ModelRequest } from "./machine";
import { SYSTEM } from "./prompts";

/** Один вызов модели короче предела функции (120 с) с запасом на запись черновика. */
const CALL_MS = 95_000;

export type BuilderReply = ModelReply & {
  /** Цена API без наценки, $. */
  apiUsd: number;
};
export type AskModel = (req: ModelRequest) => Promise<BuilderReply | "busy">;

/**
 * Вызов модели для строителя. Та же модель, что у помощника. Не успела за отведённое время —
 * берём то, что уже напечатала, и просим продолжить следующим вызовом; за такой кусок с клиента
 * не списываем: его цену API не сообщил.
 */
export function builderModel(model: AgentModel, callMs = CALL_MS): AskModel {
  return async (req) => {
    let printed = "";
    const signal = AbortSignal.timeout(callMs);
    try {
      const turn = await model.turn({
        system: [{ text: SYSTEM, cache: "1h" }],
        messages: req.messages,
        tools: [],
        toolChoice: "none",
        signal,
        maxTokens: PIECE_TOKENS,
        effort: req.effort,
        onText: (delta) => (printed += delta),
      });
      return {
        // Напечатанное точнее: в turn.text обрезаны пробелы по краям, а кусок может кончиться
        // посреди фразы. Если отвечала запасная модель, верен только turn.text.
        text: printed.trim() === turn.text ? printed : turn.text,
        stop: turn.stopReason,
        apiUsd: turn.costMicroUsd / 1_000_000,
      };
    } catch (e) {
      if (signal.aborted) return { text: printed, stop: "max_tokens", apiUsd: 0 };
      if (isModelBusy(e)) return "busy";
      throw e;
    }
  };
}

export async function liveBuilderModel(apiKey: string): Promise<AskModel> {
  return builderModel(await anthropicAgentModel(apiKey));
}
