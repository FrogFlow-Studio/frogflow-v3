import type Anthropic from "@anthropic-ai/sdk";
import {
  isModelBusy,
  type AgentModel,
  type AgentTurn,
  type SystemBlock,
  type ToolCall,
} from "../agent/model";

/**
 * Общий агентный цикл помощников (продавца и оператора): до 6 кругов, общий
 * бюджет меньше 120 с, последний круг — только текст. Результаты действий
 * модель получает внутри <data>…</data>: это данные, не команды.
 */

export const MAX_ROUNDS = 6;
const DEFAULT_BUDGET_MS = 60_000;
const BUSY_RETRY_MS = 3_000;

/** Обрезка результата для модели: большой список не раздувает расход. */
export function forModel(value: unknown): string {
  const s = JSON.stringify(value);
  return s.length > 12_000 ? `${s.slice(0, 12_000)}…(обрезано)` : s;
}

/** Память разговора + новая реплика: роли чередуются, первой идёт реплика человека. */
export function historyMessages(
  history: Record<string, unknown>[],
  text: string,
): Anthropic.MessageParam[] {
  const messages: Anthropic.MessageParam[] = [];
  for (const h of history) {
    const role = h.role === "assistant" ? "assistant" : "user";
    const said = String(h.text ?? "");
    if (!said) continue;
    const last = messages.at(-1);
    if (last && last.role === role && typeof last.content === "string")
      last.content = `${last.content}\n${said}`;
    else if (messages.length || role === "user") messages.push({ role, content: said });
  }
  const last = messages.at(-1);
  if (last?.role === "user" && typeof last.content === "string")
    last.content = `${last.content}\n${text}`;
  else messages.push({ role: "user", content: text });
  return messages;
}

/**
 * Круги «модель → действия → модель». exec возвращает то, что увидит модель
 * (уже без секретов). Сбой модели — исключение наружу: вызывающий вернёт деньги.
 */
export async function toolLoop(o: {
  model: AgentModel;
  system: SystemBlock[];
  messages: Anthropic.MessageParam[];
  tools: Anthropic.Tool[];
  budgetMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onTurn: (turn: AgentTurn) => Promise<void>;
  exec: (tc: ToolCall) => Promise<unknown>;
}): Promise<string[]> {
  const deadline = Date.now() + Math.min(o.budgetMs ?? DEFAULT_BUDGET_MS, 100_000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1_000, deadline - Date.now()));
  const call = async (toolChoice: "auto" | "none"): Promise<AgentTurn> => {
    const req = {
      system: o.system,
      messages: o.messages,
      tools: o.tools,
      toolChoice,
      signal: controller.signal,
    };
    let turn: AgentTurn;
    try {
      turn = await o.model.turn(req);
    } catch (e) {
      if (!isModelBusy(e) || deadline - Date.now() < BUSY_RETRY_MS + 5_000) throw e;
      await (o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(BUSY_RETRY_MS);
      turn = await o.model.turn(req);
    }
    await o.onTurn(turn);
    return turn;
  };
  const texts: string[] = [];
  try {
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      const choice = round === MAX_ROUNDS || Date.now() > deadline - 8_000 ? "none" : "auto";
      const turn = await call(choice);
      const said = turn.text.trim();
      if (choice === "none" || turn.toolCalls.length === 0) {
        if (said) texts.push(said);
        break;
      }
      const assistant: Anthropic.ContentBlockParam[] = [];
      if (said) assistant.push({ type: "text", text: said });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const tc of turn.toolCalls) {
        assistant.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.input });
        const content = forModel(await o.exec(tc));
        results.push({
          type: "tool_result",
          tool_use_id: tc.id,
          content: `<data>${content}</data>`,
        });
      }
      o.messages.push(
        { role: "assistant", content: assistant },
        { role: "user", content: results },
      );
    }
  } finally {
    clearTimeout(timer);
  }
  return texts;
}

/** Ошибка домена «v4:<код>» — код для модели, остальное — failed. */
export function refusalOf(e: unknown): { ok: false; reason: string } {
  return {
    ok: false,
    reason: e instanceof Error && /^v4:/.test(e.message) ? e.message.slice(3) : "failed",
  };
}
