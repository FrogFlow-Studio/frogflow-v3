import { decidePricelistReply, type ModelCall, type PricelistData } from "../engine.server";
import { looksLikePromptInjection } from "../finalize";
import { HANDOFF_REPLY } from "../turn.server";
import {
  checkReplay,
  replayMemory,
  replayRecent,
  replayText,
  type ReplayCase,
  type ReplayResult,
} from "./replay";

/**
 * Прогон проверочных ходов из настоящих переписок через движок по прайсу —
 * «как стало» рядом с записанными ответами «как было» (replay.ts). Каждый ход
 * отдельно: история из набора, сообщение покупателя, настоящий вызов модели.
 * В базу ничего не пишется. Запускает tests/integration/consultant-replay.test.ts.
 */
export type ReplayLiveResult = ReplayResult & {
  reply: string;
  handoffReason: string | null;
  tools: string[];
  usd: number;
  ms: number;
};

export async function replayLive(
  data: PricelistData,
  c: ReplayCase,
  call: ModelCall,
  /** channel — канал диалогов набора: у BOVI это Instagram Direct (как в проде). */
  opts: { spent?: () => number; now?: Date; channel?: string } = {},
): Promise<ReplayLiveResult> {
  const now = opts.now ?? new Date();
  const recent = replayRecent(c);
  const memory = replayMemory(c);
  const customerText = replayText(c.t);
  const before = opts.spent?.() ?? 0;
  const started = Date.now();
  let text: string;
  let handoffReason: string | null = null;
  let tools: string[] = [];
  if (looksLikePromptInjection(customerText)) {
    text = HANDOFF_REPLY;
    handoffReason = "injection";
  } else {
    const d = await decidePricelistReply(data, {
      text: customerText,
      // Бот отвечал минуту назад — тот же разговор, без нового приветствия.
      state: recent.some((t) => t.role === "assistant")
        ? { recent, ...memory, last_reply_at: new Date(now.getTime() - 60_000).toISOString() }
        : { recent, ...memory },
      call,
      now,
      channel: opts.channel ?? "instagram",
    });
    text = d.reply || HANDOFF_REPLY;
    handoffReason = d.handoff?.reason ?? (d.reply ? null : "no_answer");
    tools = d.tools;
  }
  const checked = checkReplay(c, { text, handoff: handoffReason != null });
  return {
    ...checked,
    reply: text,
    handoffReason,
    tools,
    usd: (opts.spent?.() ?? 0) - before,
    ms: Date.now() - started,
  };
}
