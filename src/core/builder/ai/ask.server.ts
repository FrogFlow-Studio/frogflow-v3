import { env } from "@/config/env";
import { platformAiKey } from "@/core/ai/client.server";
import {
  MAX_AUDIO_BYTES,
  transcribeAudio,
  WHISPER_USD_PER_MINUTE,
} from "@/core/speech/transcribe.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { builderAiAccess } from "./access.server";
import { answerPrompt, readAnswer, readRoute, routePrompt, type AiAsk, type AiReply } from "./ask";
import { chatModel, paid, paidCall, type QuickModel } from "./call.server";

/** Бронь на один вызов, $: с запасом к настоящей цене, лишнее возвращается сразу. */
const ANSWER_USD = 0.01;
const ROUTE_USD = 0.003;
const HEAR_USD = 0.02;
/** Дольше двух минут голосовое не слушаем. Канал не сказал длину — судим по размеру. */
const VOICE_SECONDS = 120;
const VOICE_BYTES = 2_000_000;

export interface Voice {
  bytes: Uint8Array<ArrayBuffer>;
  /** Расширение файла: по нему распознаётся формат. */
  ext: string;
}
export interface AskDeps {
  /** Скачать голосовое клиента; null — файла уже нет. */
  voice: (file: string) => Promise<Voice | null>;
  model?: QuickModel;
  hear?: (v: Voice) => Promise<{ text: string; seconds: number } | null>;
}

/** Есть ли на платформе распознавание речи. */
export const canHear = (): boolean => Boolean(env().OPENAI_API_KEY?.trim());

/** Ответ на вопрос клиента, раздел по свободной фразе или текст голосового: за счёт владельца. */
export async function askAi(ctx: TenantContext, ask: AiAsk, deps: AskDeps): Promise<AiReply> {
  const access = await builderAiAccess(ctx);
  if (access !== "ok") return { ok: false, why: access };
  if (ask.job === "hear") return hear(ctx, ask, deps);
  const model = deps.model ?? chatModel(platformAiKey()!);
  if (ask.job === "route") {
    const r = await paidCall(ctx, ROUTE_USD, { ...routePrompt(ask), maxTokens: 100 }, model);
    return r.ok ? readRoute(r.text, ask.options.length) : r;
  }
  const r = await paidCall(ctx, ANSWER_USD, { ...answerPrompt(ask), maxTokens: 1200 }, model);
  return r.ok ? readAnswer(r.text, ask) : r;
}

async function hear(
  ctx: TenantContext,
  ask: Extract<AiAsk, { job: "hear" }>,
  deps: AskDeps,
): Promise<AiReply> {
  if (!deps.hear && !canHear()) return { ok: false, why: "model" };
  if ((ask.seconds ?? 0) > VOICE_SECONDS) return { ok: false, why: "unsure" };
  const voice = await deps.voice(ask.file);
  if (!voice?.bytes.length) return { ok: false, why: "model" };
  if (voice.bytes.length > (ask.seconds === undefined ? VOICE_BYTES : MAX_AUDIO_BYTES))
    return { ok: false, why: "unsure" };
  return paid(ctx, HEAR_USD, async () => {
    const r = await (deps.hear ?? transcribeAudio)(voice);
    if (!r) throw new Error("распознавание речи не ответило");
    return { text: r.text, usd: (r.seconds / 60) * WHISPER_USD_PER_MINUTE };
  });
}
