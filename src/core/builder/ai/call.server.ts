import type { AiHold } from "@/core/ai/balance";
import { isModelBusy, type AgentModel } from "@/core/assistant/agent/model";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { previewReadonly } from "@/lib/preview";

/** Короткий вопрос к модели: правила и одно сообщение. Подменяется в тестах. */
export interface QuickRequest {
  system: string;
  prompt: string;
  maxTokens: number;
}
export type QuickModel = (req: QuickRequest) => Promise<{
  text: string;
  /** Чем кончился ответ: refusal и max_tokens — не ответ. */
  stop?: string | undefined;
  /** Цена API без наценки, $. */
  usd: number;
}>;

export type QuickResult =
  | { ok: true; text: string }
  /** short — на ИИ-балансе не хватает; model — модель не ответила, можно повторить. */
  | { ok: false; why: "short" | "model" };

/**
 * Один оплаченный вызов: сперва бронь на ИИ-балансе магазина, потом модель, потом расчёт по её
 * цене. Вызов не повторяем: он мог дойти и списаться у платформы.
 */
export const paidCall = (
  ctx: TenantContext,
  reserveUsd: number,
  req: QuickRequest,
  model: QuickModel,
): Promise<QuickResult> => paid(ctx, reserveUsd, () => model(req));

/** То же для любого платного вызова: распознавание речи модели не задаёт вопросов. */
export async function paid(
  ctx: TenantContext,
  reserveUsd: number,
  run: () => ReturnType<QuickModel>,
): Promise<QuickResult> {
  const { aiReserve, aiRelease, aiSettle } = await import("@/core/ai/balance");
  let hold: AiHold | "short" | "failed" = await aiReserve(ctx, "builder", reserveUsd);
  if (typeof hold === "string") return { ok: false, why: hold === "short" ? "short" : "model" };
  try {
    const r = await run();
    const taken = hold;
    hold = "failed";
    await aiSettle(ctx, taken, r.usd);
    if (r.stop === "refusal" || r.stop === "max_tokens" || !r.text.trim())
      return { ok: false, why: "model" };
    return { ok: true, text: r.text };
  } catch (e) {
    if (!isModelBusy(e)) console.error(`[builder:${ctx.tenant.id}] ИИ:`, e);
    if (typeof hold !== "string") await aiRelease(ctx, hold);
    return { ok: false, why: "model" };
  }
}

const EDITOR_MS = 95_000;

/** Модель помощника для работы владельца над текстами: тут важнее язык, чем скорость. */
export const editorModel =
  (model: AgentModel): QuickModel =>
  async (req) => {
    const turn = await model.turn({
      system: [{ text: req.system, cache: false }],
      messages: [{ role: "user", content: req.prompt }],
      tools: [],
      toolChoice: "none",
      signal: AbortSignal.timeout(EDITOR_MS),
      maxTokens: req.maxTokens,
      effort: "low",
    });
    return { text: turn.text, stop: turn.stopReason, usd: turn.costMicroUsd / 1_000_000 };
  };

/** Быстрая модель для ответов клиентам: человек ждёт в чате. */
export const CHAT_MODEL = "claude-haiku-5-5";
const CHAT_MS = 25_000;

export const chatModel =
  (apiKey: string): QuickModel =>
  async (req) => {
    if (previewReadonly()) throw new Error("конструктор: предпросмотр, модель выключена");
    const { callUsd } = await import("@/core/consultant/engine.server");
    const { aiClient } = await import("@/core/ai/client.server");
    const { modelParams } = await import("@/core/ai/pure");
    const r = await aiClient({ apiKey, maxRetries: 0, timeout: CHAT_MS }).messages.create(
      {
        model: CHAT_MODEL,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: "user", content: req.prompt }],
        ...modelParams(CHAT_MODEL),
      },
      { signal: AbortSignal.timeout(CHAT_MS) },
    );
    return {
      text: r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(""),
      stop: r.stop_reason ?? undefined,
      usd: callUsd(CHAT_MODEL, r.usage),
    };
  };
