import Anthropic from "@anthropic-ai/sdk";
import { env, envPresence } from "@/config/env";
import { AI_GATEWAY_DEFAULT_URL, gatewayBody } from "./gateway";
import { geminiFetch } from "./gemini";

/**
 * Ключ ИИ платформы. Задан AI_GATEWAY_API_KEY — все вызовы Claude идут через
 * Vercel AI Gateway (оплата в Vercel), иначе напрямую в Anthropic по
 * ANTHROPIC_API_KEY. Откат — убрать AI_GATEWAY_API_KEY из окружения.
 */
export function platformAiKey(): string | undefined {
  const e = env();
  return (
    e.AI_GATEWAY_API_KEY?.trim() ||
    e.ANTHROPIC_API_KEY?.trim() ||
    (geminiDirect() ? e.AI_GOOGLE_API_KEY?.trim() : undefined) ||
    undefined
  );
}

/** Без разбора всего окружения: годится там, где env() ещё не обязателен. */
export function platformAiConfigured(): boolean {
  const present = envPresence();
  return present.has("AI_GATEWAY_API_KEY") || present.has("ANTHROPIC_API_KEY");
}

/**
 * Временно: модель `google/…` в AI_MODEL_OVERRIDE и ключ AI_GOOGLE_API_KEY —
 * вызовы ключом платформы идут напрямую в Google Gemini (core/ai/gemini.ts),
 * мимо Anthropic и шлюза: бесплатный тариф шлюза Gemini не пускает.
 */
export function geminiDirect(): { model: string; apiKey: string } | null {
  const e = env();
  const model = e.AI_MODEL_OVERRIDE?.trim();
  const apiKey = e.AI_GOOGLE_API_KEY?.trim();
  return model?.startsWith("google/") && apiKey ? { model, apiKey } : null;
}

/** Через шлюз ли идёт вызов с этим ключом: только ключ шлюза из окружения. */
export function viaGateway(apiKey: string): boolean {
  const gw = env().AI_GATEWAY_API_KEY?.trim();
  return Boolean(gw) && apiKey === gw;
}

const gatewayFetch: typeof fetch = (input, init) => {
  if (!init || typeof init.body !== "string") return fetch(input, init);
  const e = env();
  const body = gatewayBody(init.body, {
    model: e.AI_MODEL_OVERRIDE,
    googleKey: e.AI_GOOGLE_API_KEY,
  });
  return fetch(input, { ...init, body });
};

type ClientOpts = { apiKey: string; maxRetries: number; timeout: number };

/**
 * Клиент Anthropic SDK. С ключом шлюза — адрес шлюза и имена моделей
 * `anthropic/…`; формат запросов и ответов (инструменты, кеш, картинки,
 * usage) тот же. Чужой ключ (например, прогон экзамена) идёт напрямую.
 */
export function aiClient({ apiKey, maxRetries, timeout }: ClientOpts): Anthropic {
  const gemini = geminiDirect();
  if (gemini && apiKey === platformAiKey())
    return new Anthropic({
      apiKey: "gemini",
      maxRetries,
      timeout,
      baseURL: "https://gemini.invalid",
      fetch: geminiFetch({ ...gemini, timeout }),
    });
  if (!viaGateway(apiKey)) return new Anthropic({ apiKey, maxRetries, timeout });
  return new Anthropic({
    apiKey,
    maxRetries,
    timeout,
    baseURL: env().AI_GATEWAY_URL?.trim() || AI_GATEWAY_DEFAULT_URL,
    fetch: gatewayFetch,
  });
}
